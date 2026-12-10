# HoldMeNot store launch: iOS (App Store) and Android (Google Play)

Both apps are the same Expo code as the web app (`apps/mobile`). EAS builds them in the cloud, so you don't need Xcode or Android Studio.

| | |
|---|---|
| App name | HoldMeNot (store name "HoldMeNot: AI Phone Assistant") |
| Bundle ID (iOS) | `com.holdmenot.app`: a new App Store Connect app. The old "Ringo/RingVo" app (`app.ringo.mobile`, 6838868291) is retired. |
| Package (Android) | `com.holdmenot.app`: a new Play Console app. The old "Ringo" Play app (`app.ringo.mobile`) is retired. |
| Version | 1.2.0. Build numbers come from EAS (`appVersionSource: remote`, `autoIncrement`). |
| Privacy policy | `https://holdmenot.com/privacy.html` |
| Terms (EULA) | `https://holdmenot.com/terms.html` |
| Support | `holdmenot.support@gmail.com` |
| Account deletion | In the app: Settings → Delete my account. Web: the same, at the CloudFront URL. |

## Ready in the code

- Store icons: an opaque 1024 px App Store icon; Android adaptive icon (foreground, background, monochrome for themed icons); a white notification icon; a splash screen.
- Push notifications: the Android channel `calls` is high priority. Tapping a notification opens the call, even when the app was closed.
- Permissions are the minimum: contacts (only when you pick one) and notifications. Android blocks microphone, camera, location, phone state and storage. iOS ships a privacy manifest with no tracking, and declares no non-exempt encryption.
- Settings has Privacy, Terms, Help & support, the app version, Send feedback, and an auto-renew disclosure next to the plan.
- 4–5 star feedback opens the system "Rate this app" sheet.
- SMS: STOP and HELP are handled, and the privacy policy says mobile numbers aren't shared.

## Security in place

| Area | What Ringo does |
|---|---|
| Sign-in | Google or Apple only, through Cognito (OAuth code + PKCE). No passwords. The API rejects any other identity. |
| Tokens on the phone | iOS Keychain / Android Keystore, this device only (not in iCloud or backups). A private browser session for sign-in. 1-hour ID token, 30-day refresh token, revoked on sign-out. |
| Network | HTTPS only: App Transport Security with no exceptions; Android cleartext off. The load balancer accepts only CloudFront. All webhooks are signature-checked. |
| Firewall | AWS WAF: common rules, known bad inputs, IP reputation, 3000 requests / 5 min per IP. |
| Data | Encrypted at rest (KMS) and in transit. Recordings expire after 90 days. Account numbers and PINs are never stored. |
| Deletion | Permanently deletes the user, calls, messages, Retell recordings and transcripts, the Ringo number, the calendar link, the Stripe subscription, the RevenueCat customer and the sign-in. App Store / Google Play subscriptions can only be cancelled by the user, so the app tells them before deleting. |
| Calls | Ringo says it's an AI and that the call may be recorded. Emergency and premium numbers are blocked. Monthly budget, 2 concurrent calls per user. |

## Accounts you need

1. **Expo** (free), at expo.dev.
2. **Apple Developer Program** ($99/year), at developer.apple.com/programs. A company account needs a D-U-N-S number.
3. **Google Play Console** ($25 once), at play.google.com/console. New personal accounts must run a closed test with 12 testers for 14 days before production. Organization accounts skip this.

## 1. Link the project to EAS (once)

```sh
cd /tmp/ringo-src/apps/mobile
npx eas-cli login
npx eas-cli init          # creates the EAS project and writes extra.eas.projectId into app.json (needed for push)
```
Commit the `app.json` change.

## 2. Sign in with Apple (do this before the first production build)

Production builds show "Sign in with Apple" (`EXPO_PUBLIC_APPLE_SIGN_IN=true` in `eas.json`). Apple requires it next to Google (guideline 4.8). Cognito must know about Apple first.

At developer.apple.com → Certificates, IDs & Profiles:
1. **Identifiers → App IDs**: `com.holdmenot.app`, with *Sign in with Apple* and *In-App Purchase* enabled (EAS registers it and turns these on during the first build).
2. **Identifiers → Services IDs**: e.g. `app.ringo.signin`, with Sign in with Apple enabled.
   - Domain: `ringo-dev-334076860223.auth.us-east-2.amazoncognito.com`
   - Return URL: `https://ringo-dev-334076860223.auth.us-east-2.amazoncognito.com/oauth2/idpresponse`
3. **Keys**: create a key with *Sign in with Apple* and download `AuthKey_XXXX.p8`. Note the Key ID. The Team ID is at the top right.

Then run `sh ~/holdmenot-apple-setup.sh TEAM_ID KEY_ID app.ringo.signin ~/Downloads/AuthKey_XXXX.p8`.

## 3. iOS: create the HoldMeNot app, build, TestFlight, App Store

1. **Create the app record** (App Store Connect → Apps → + → New App):
   - Platform iOS · Name **HoldMeNot: AI Phone Assistant** (if taken, try "HoldMeNot – Skip the Hold") · Primary language English (U.S.)
   - Bundle ID **`com.holdmenot.app`**. If it isn't in the list yet, run the build in step 2 first (EAS registers it), then come back.
   - SKU `holdmenot-ios` · User access: Full access
   - Apple ID **6844647388** (already in `eas.json` → `submit.production.ios.ascAppId`).
2. **Build and upload:**
   ```sh
   cd ~/ringo-src/apps/mobile
   npx eas-cli build -p ios --profile production   # sign in with your Apple ID; answer Yes to creating the bundle ID, certificate, profile and push key
   npx eas-cli submit -p ios --latest
   ```
3. **App Information:**
   - Subtitle: `Skip hold. Never miss a call.` · Category: Productivity, secondary Business
   - Content rights: "Does not contain third-party content"
   - Age rating: answer the questionnaire (all "None"/"No"; no unrestricted web access, no user-to-user messaging), then under **Age Rating Override** choose **18+** to match the Terms.
   - License agreement: Custom EULA → paste a link line pointing to https://holdmenot.com/terms.html (or keep Apple's standard EULA; the Terms link is in the description and app either way).
4. **Pricing and Availability:** Price Free · Availability **United States only**.
5. **App Privacy:** Privacy Policy URL `https://holdmenot.com/privacy.html`. Data types, all *Linked to you*, *App Functionality* only, **not** used for tracking:
   Contact Info (Name, Email, Phone, Physical address) · User Content (Audio data, Other user content) · Contacts · Identifiers (User ID, Device ID) · Purchases (Purchase history) · Diagnostics (Crash data, Other diagnostic data).
6. **Subscriptions** (Monetization → Subscriptions), after the Paid Apps agreement is active:
   - Group **HoldMeNot** → Auto-renewable **HoldMeNot monthly**, product ID **`holdmenot_monthly`**, duration 1 month, price **$9.99** (US).
   - Localization: display name "HoldMeNot monthly", description "Unlimited calls by your AI phone assistant."
   - Review screenshot: the Settings → Plan card. Review note: "Settings → Plan → Subscribe. Restore purchases is on the same card."
   - Group localization: app name "HoldMeNot".
7. **Version 1.2.0 page:** paste the text from `apps/mobile/store/listing.md`, add 6.9" iPhone screenshots (1320×2868), select the build, and under **In-App Purchases and Subscriptions** add `holdmenot_monthly` (the first subscription must be submitted with a version).
   - Support URL `https://holdmenot.com` · Marketing URL `https://holdmenot.com` · Copyright `2026 HoldMeNot` (change to `2026 AIforHuman LLC` after the transfer)
   - App Review contact: your name, phone, holdmenot.support@gmail.com. Sign-in required: No demo account needed (see the notes in listing.md).
8. Submit for review.

Payments (guideline 3.1.1): the old app was rejected at 1.2.0 (9) for selling through Stripe, so the phone apps now sell only through In-App Purchase (RevenueCat). The web app keeps Stripe, and a subscription from either unlocks calls everywhere. See "In-app subscriptions" below.

## 4. Android: build, internal testing, Play

```sh
npx eas-cli build -p android --profile production     # .aab; EAS creates and keeps the upload keystore
```

1. **Push (FCM v1)**:
   - In Firebase console, add a project and an Android app with package `com.holdmenot.app`.
   - Go to **Project settings → Service accounts → Generate new private key**.
   - Run `npx eas-cli credentials -p android`, then choose production → Google Service Account → *Push Notifications (FCM V1)*, and upload the JSON.
   - In the same Firebase app, download **`google-services.json`** and save it as `apps/mobile/google-services.json`. Then set `android.googleServicesFile` to `./google-services.json` in `app.json`. Android can't get a push token without it. The file only identifies the Firebase app (it isn't a secret), so it's committed.
   - Build again after this.
2. In Play Console, **Create app**: name Ringo, App, Free, then accept the declarations.
3. **Upload key for `eas submit`**:
   - In Google Cloud, create a service account in the project linked to Play and add a JSON key.
   - In Play Console → **Users and permissions**, invite that service account's email with *Release* permissions.
   - Save the key as `apps/mobile/google-play-service-account.json`. It's gitignored.
4. The **first upload must be manual**, because Play needs an app before the API works. Download the `.aab` from the EAS build page and upload it in **Testing → Internal testing → Create release**. After that, `npx eas-cli submit -p android --latest` sends builds to the internal track as drafts (`eas.json`).
5. Under **App content**:
   - **Privacy policy**: the URL above.
   - **App access**: give the same demo account and instructions as for Apple.
   - **Ads**: none.
   - **Content rating** (IARC questionnaire): Utility/Productivity, no objectionable content, gives Everyone.
   - **Target audience**: 18+.
   - **Data safety**: data is encrypted in transit and users can request deletion (in-app and web). Collected and not shared, for app functionality and account management:
     - Personal info: name, email, phone, address.
     - Audio: call recordings.
     - Messages: SMS replies.
     - Contacts.
     - App activity.
     - App info and performance.
     - Device IDs: push token.
     - Financial info: purchase history (via Google Play Billing and RevenueCat).

     Processors such as Retell, Twilio, RevenueCat and Google count as service providers, not "sharing".
   - **Account deletion**: give the web URL (`https://dhab8f4nxogwy.cloudfront.net`, then Settings → Delete my account) and describe what's deleted.
   - **Financial features**: none. **Government**: no. **Health**: no.
6. Fill in the **Store listing**:
   - Short description, up to 80 characters: *Your AI assistant that calls businesses for you and answers calls you miss.*
   - Full description.
   - Graphics: 512×512 icon (`assets/app-icon.png`, resized), 1024×500 feature graphic, at least 2 phone screenshots.
7. Testing, then production:
   - **Personal account:** promote from internal to closed testing with 12+ testers for 14 days, then apply for production.
   - **Organization account:** go straight to production.
   - Google Play Billing: the Android app sells through Play Billing (RevenueCat), the same as iOS.

## In-app subscriptions (App Store and Google Play)

The app uses `react-native-purchases`; the RevenueCat customer ID is the HoldMeNot user ID. The server re-reads the customer from RevenueCat's REST API on each webhook and right after a purchase (`POST /v1/billing/store/sync`), so the RevenueCat record is the source of truth.

1. **App Store Connect:**
   - Business: sign the Paid Apps agreement and add bank and tax details. Products can't be bought until this is active.
   - Your app → Monetization → Subscriptions: create the group "HoldMeNot", then an auto-renewable subscription with product ID `holdmenot_monthly`, 1 month, $9.99. Add a display name, description and review screenshot (the Plan card).
   - Users and Access → Integrations → In-App Purchase: generate a key (.p8) for RevenueCat.
2. **Play Console:** set up a payments profile. Monetize → Subscriptions: create `holdmenot_monthly` with a monthly base plan at $9.99. Create a service account with financial access for RevenueCat.
3. **RevenueCat** (free up to $2.5k/month revenue):
   - Create a project with an App Store app (bundle `com.holdmenot.app`, upload the .p8) and a Play Store app (package `com.holdmenot.app`, upload the service-account JSON).
   - Product catalog: entitlement `holdmenot_pro`, attach both `holdmenot_monthly` products; offering `default` with a Monthly package.
4. Run `sh ~/holdmenot-iap-deploy.sh` and paste the secret key and the two public keys. It prints the webhook URL and Authorization value to add in RevenueCat → Integrations → Webhooks, then redeploys the API.
5. Build new iOS and Android versions (the public keys are built in), and test with a sandbox Apple ID or a Play license tester.
6. Submit with the subscription attached to the version (App Store: the version page → In-App Purchases and Subscriptions), and reply to App Review that the app now uses In-App Purchase.

## Releasing updates

- **JS-only changes** (screens, copy): run `eas build` and `eas submit` again. Build numbers auto-increment. You can add EAS Update later for over-the-air fixes.
- **Bump `version`** in `app.json` for each store release (1.1.0, then 1.2.0, and so on).
- **API or web changes** ship separately, with `sh ~/holdmenot-dashboard-deploy.sh`. Keep the API backward-compatible, because old app versions stay installed.

## Before public launch

- Rotate the Retell, Twilio, Google and Stripe keys that were shared in chat. Restrict the Google key to the Places API.
- Register A2P 10DLC in Twilio so US carriers deliver Ringo's texts.
- Get a legal review of `privacy.html` and `terms.html`, of call recording (all-party-consent states), and of TCPA.
- Set up a custom domain (e.g. `ringo.app`) with `-c domainName=…`, then update the URLs above, `eas.json` and Cognito.
- Create a `prod` stack (`-c stage=prod`): Multi-AZ database, deletion protection, 14-day backups.
