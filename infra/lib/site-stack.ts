import { fileURLToPath } from "node:url";
import { CfnOutput, Duration, RemovalPolicy, Stack, type StackProps } from "aws-cdk-lib";
import * as s3 from "aws-cdk-lib/aws-s3";
import * as s3deploy from "aws-cdk-lib/aws-s3-deployment";
import * as cloudfront from "aws-cdk-lib/aws-cloudfront";
import * as origins from "aws-cdk-lib/aws-cloudfront-origins";
import * as acm from "aws-cdk-lib/aws-certificatemanager";
import * as route53 from "aws-cdk-lib/aws-route53";
import * as targets from "aws-cdk-lib/aws-route53-targets";
import type { Construct } from "constructs";

/**
 * HoldMeNot marketing site (apps/site/public): a static page and the demo video, from a private S3
 * bucket behind CloudFront. Separate from the app stack so a site deploy can never touch the API.
 */
export class HoldMeNotSiteStack extends Stack {
  constructor(scope: Construct, id: string, props?: StackProps) {
    super(scope, id, props);
    // Custom domain (ringvo.me). The cert must live in us-east-1 for CloudFront; pass its ARN with
    // -c siteCertArn=... once ACM shows it as Issued. Without it the site stays on *.cloudfront.net.
    const certArn = this.node.tryGetContext("siteCertArn") as string | undefined;
    const domains = ((this.node.tryGetContext("siteDomains") as string | undefined) ?? "ringvo.me,www.ringvo.me").split(",").map((d) => d.trim()).filter(Boolean);
    const bucket = new s3.Bucket(this, "Site", {
      blockPublicAccess: s3.BlockPublicAccess.BLOCK_ALL,
      enforceSSL: true,
      encryption: s3.BucketEncryption.S3_MANAGED,
      removalPolicy: RemovalPolicy.DESTROY,
      autoDeleteObjects: true,
    });
    // Clean URLs: "/faq/" and "/faq" both serve /faq/index.html (one folder per page, built by apps/site/build.mjs).
    const indexFn = new cloudfront.Function(this, "Index", {
      runtime: cloudfront.FunctionRuntime.JS_2_0,
      code: cloudfront.FunctionCode.fromInline(`function handler(event) {
  var r = event.request;
  var h = r.headers.host && r.headers.host.value;
  if (h && h.indexOf("www.") === 0) {
    var qs = Object.keys(r.querystring).map(function (k) { return k + "=" + r.querystring[k].value; }).join("&");
    return { statusCode: 301, statusDescription: "Moved Permanently", headers: { location: { value: "https://" + h.slice(4) + r.uri + (qs ? "?" + qs : "") } } };
  }
  if (r.uri.endsWith("/")) r.uri += "index.html";
  else if (r.uri.split("/").pop().indexOf(".") === -1) r.uri += "/index.html";
  return r;
}`),
    });
    const headers = new cloudfront.ResponseHeadersPolicy(this, "Headers", {
      securityHeadersBehavior: {
        strictTransportSecurity: { accessControlMaxAge: Duration.days(365), includeSubdomains: true, override: true },
        contentTypeOptions: { override: true },
        frameOptions: { frameOption: cloudfront.HeadersFrameOption.DENY, override: true },
        referrerPolicy: { referrerPolicy: cloudfront.HeadersReferrerPolicy.STRICT_ORIGIN_WHEN_CROSS_ORIGIN, override: true },
        contentSecurityPolicy: {
          override: true,
          contentSecurityPolicy: "default-src 'self'; script-src 'self' 'inline-speculation-rules'; style-src 'self'; img-src 'self' data:; media-src 'self'; font-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'none'; object-src 'none'",
        },
      },
    });
    const dist = new cloudfront.Distribution(this, "Cdn", {
      comment: "HoldMeNot marketing site",
      defaultRootObject: "index.html",
      priceClass: cloudfront.PriceClass.PRICE_CLASS_100,
      ...(certArn ? { certificate: acm.Certificate.fromCertificateArn(this, "Cert", certArn), domainNames: domains } : {}),
      defaultBehavior: {
        origin: origins.S3BucketOrigin.withOriginAccessControl(bucket),
        viewerProtocolPolicy: cloudfront.ViewerProtocolPolicy.REDIRECT_TO_HTTPS,
        cachePolicy: cloudfront.CachePolicy.CACHING_OPTIMIZED,
        compress: true,
        responseHeadersPolicy: headers,
        functionAssociations: [{ function: indexFn, eventType: cloudfront.FunctionEventType.VIEWER_REQUEST }],
      },
      errorResponses: [
        { httpStatus: 403, responseHttpStatus: 404, responsePagePath: "/404.html", ttl: Duration.minutes(5) },
        { httpStatus: 404, responseHttpStatus: 404, responsePagePath: "/404.html", ttl: Duration.minutes(5) },
      ],
    });
    new s3deploy.BucketDeployment(this, "Deploy", {
      sources: [s3deploy.Source.asset(fileURLToPath(new URL("../../apps/site/public", import.meta.url)))],
      destinationBucket: bucket,
      distribution: dist,
      distributionPaths: ["/*"],
      memoryLimit: 512,
    });
    new CfnOutput(this, "SiteUrl", { value: certArn ? `https://${domains[0]}` : `https://${dist.distributionDomainName}` });
    // DNS for the custom domain, when the Route53 zone ID is given (-c siteZoneId=...).
    const zoneId = this.node.tryGetContext("siteZoneId") as string | undefined;
    const apex = domains[0];
    if (certArn && zoneId && apex) {
      const zone = route53.HostedZone.fromHostedZoneAttributes(this, "Zone", { hostedZoneId: zoneId, zoneName: apex });
      const target = route53.RecordTarget.fromAlias(new targets.CloudFrontTarget(dist));
      domains.forEach((d, i) => {
        new route53.ARecord(this, `A${i}`, { zone, recordName: d, target });
        new route53.AaaaRecord(this, `AAAA${i}`, { zone, recordName: d, target });
      });
    }
    new CfnOutput(this, "CloudFrontDomain", { value: dist.distributionDomainName });
  }
}
