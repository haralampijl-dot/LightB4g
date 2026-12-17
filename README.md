# LightB4g

LightB4g is a lightweight real-time messenger built with vanilla JavaScript, Firebase Authentication, and Cloud Firestore.

## Features
- Email/password registration and login with email verification
- Optional anonymous guest sign-in
- User profiles and one-to-one messaging
- Realtime user and message updates
- Profile settings and password update
- Responsive dark interface

## Deploy
Netlify builds the static site into `dist/` and deploys server functions from `netlify/functions/`. The build command is configured in `netlify.toml`.

## Firebase setup
1. In Firebase Console, enable Authentication providers: Email/Password and Anonymous.
2. Create a Cloud Firestore database.
3. Publish the rules from `firestore.rules` in Firestore Database → Rules.
4. The Firebase web config is in `firebase-config.js`. Do not add a service-account private key to the website.
5. Email verification is sent by Firebase Authentication.

The admin panel is intentionally disabled until secure server-side administrator claims are configured. Never grant admin rights from a browser-editable profile field.

## Admin panel setup (not enabled until secrets are configured)

The admin panel uses a Netlify Function and Firebase Admin SDK. It is intentionally unavailable until the following **server-side** environment variables are added to the Netlify site with the **Functions** scope:

- `FIREBASE_PROJECT_ID`
- `FIREBASE_CLIENT_EMAIL`
- `FIREBASE_PRIVATE_KEY` (the service-account private key; preserve newlines or use escaped `\\n`)
- `ADMIN_EMAIL` (the verified Firebase account allowed to bootstrap admin access)
- `ADMIN_SETUP_SECRET` (a separate random secret of at least 24 characters)

Never commit a service-account key or share it in chat. After configuring the variables, redeploy the branch. Sign in to LightB4g with the verified administrator email, open the admin panel, and enter the setup secret once to grant the Firebase custom claim. The secret is checked only by the server.

The server enforces a five-failure lockout for 15 minutes. Stars are stored in `wallets/{uid}`; collectible gifts are stored in `gifts`. These gifts are in-app collectibles, not blockchain-minted NFTs.
