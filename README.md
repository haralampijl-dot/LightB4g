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
Publish the repository root on Netlify. Build command: none. Publish directory: `.`.

## Firebase setup
1. In Firebase Console, enable Authentication providers: Email/Password and Anonymous.
2. Create a Cloud Firestore database.
3. Publish the rules from `firestore.rules` in Firestore Database → Rules.
4. The Firebase web config is in `firebase-config.js`. Do not add a service-account private key to the website.
5. Email verification is sent by Firebase Authentication.

The admin panel is intentionally disabled until secure server-side administrator claims are configured. Never grant admin rights from a browser-editable profile field.
