import { App } from "aws-cdk-lib";
import { HoldMeNotStack } from "../lib/ringo-stack.ts";
import { HoldMeNotSiteStack } from "../lib/site-stack.ts";

const app = new App();
const stage = (app.node.tryGetContext("stage") as string) ?? "dev";
const googleClientId = app.node.tryGetContext("googleClientId") as string | undefined;
// The HoldMeNot project's AWS account (settings.aws.com → Project). Pinned so a deploy with
// other credentials fails instead of creating resources in the wrong account.
const account = app.node.tryGetContext("account") as string;
const region = app.node.tryGetContext("region") as string;
// `cdk bootstrap` and `cdk synth` don't need a real client ID; scripts/deploy.sh always passes one.
// Stack IDs keep their original names (Ringo-<stage>, RingVo-site): a new ID would make CDK
// create a second, empty stack instead of updating the live one.
new HoldMeNotStack(app, `Ringo-${stage}`, {
  stage,
  env: { account, region },
  domainName: app.node.tryGetContext("domainName") as string | undefined,
  googleClientId: googleClientId ?? "set-googleClientId.apps.googleusercontent.com",
  // -c appleTeamId=… -c appleKeyId=… -c appleServicesId=…  (see docs/store-launch.md)
  apple: app.node.tryGetContext("appleTeamId")
    ? { teamId: app.node.tryGetContext("appleTeamId"), keyId: app.node.tryGetContext("appleKeyId"), servicesId: app.node.tryGetContext("appleServicesId") }
    : undefined,
});

// Marketing site (apps/site). Deploy on its own: cdk deploy RingVo-site
new HoldMeNotSiteStack(app, "RingVo-site", { env: { account, region } });
