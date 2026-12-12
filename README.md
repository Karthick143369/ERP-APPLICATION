# TALKISAM with Firebase Cloud Firestore

This edition keeps the React interface and Express API and stores accounts, tasks, and sessions in Cloud Firestore. It starts with a fresh database. MongoDB accounts and assignments require a separate migration. Existing MongoDB sessions are not imported.

The application uses its own password authentication and role checks. Optional Google sign-in links an existing team-member account. The browser talks only to Express. Firestore access is server-side through the Firebase Admin SDK. Reports and task chat use stored data and do not call an AI service.

## Deploy to Vercel

1. Create or select a dedicated Firebase project with a **Cloud Firestore Standard** database in Native mode. Use the default database. Open Firestore and note the project ID.
2. Use an authorized Firebase CLI session from this project root to deploy the included Firestore rules and composite indexes. The rules deny direct browser access and are intended for a database dedicated to this server-side app. If your database also serves other applications, merge their rules before deploying.

   ```bash
   npx firebase-tools login
   npx firebase-tools deploy --only firestore:rules,firestore:indexes --project YOUR_FIREBASE_PROJECT_ID
   ```

   Wait until both composite indexes are enabled in the Firestore console. To remove expired sessions automatically, enable Firestore TTL on the `expiresAt` field for the `sessions` collection group. Expired sessions are rejected by the API even before Firestore removes them.
3. Push these source files to a Git repository. Import that repository in Vercel, or use the repository already linked to the Vercel project you intend to update. Set the **Root Directory** to the folder containing `vercel.json` and `package.json`, and choose **Node.js 24.x**. The config publishes Vite’s build and routes the Express API behind the same public origin.
4. In Vercel **Environment Variables → Production**, set `FIREBASE_PROJECT_ID` and add your Firebase service account JSON as the secret `FIREBASE_SERVICE_ACCOUNT_JSON`. Use a service account with Cloud Datastore User access to the project and keep the key out of the Git repository. Do not set `FIRESTORE_EMULATOR_HOST` on Vercel. Redeploy after saving the variables.
5. Create the live administrator once from a trusted local terminal. Store the key file outside the repository and keep the following seed settings in a private, ignored file named `.env.production.local`:

   ```ini
   FIREBASE_PROJECT_ID=your-project-id
   ADMIN_EMAIL=your-admin@example.com
   ADMIN_PASSWORD=your-private-password
   ```

   Run the seed against the same cloud database used by Vercel:

   ```bash
   npm ci
   GOOGLE_APPLICATION_CREDENTIALS="/absolute/path/to/service-account.json" DOTENV_CONFIG_PATH=.env.production.local npm run seed:admin
   ```

   The seed rejects existing emails and never changes an existing account. Passwords for newly created accounts must be 8–64 characters.
6. After deployment, open `/api/auth/options` on the production domain. A JSON response such as `{"google":false}` confirms the API reached Firestore. Then open `/login/admin` and sign in.

For Google sign-in, configure a Google web OAuth client with the exact callback `https://YOUR-VERCEL-DOMAIN/api/auth/google/callback` and add `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, and `GOOGLE_REDIRECT_URI` to Vercel before redeploying. Administrators create users first using their Gmail or Google Workspace email. These users can then sign in with Google.

## Run locally with the Firestore emulator

Requires Node.js 24 (or supported Node.js 22) and Java for the Firestore emulator. From the project root:

```bash
npm ci
cp .env.example .env
```

Set a private `ADMIN_PASSWORD` in `.env`. Start the emulator in one terminal:

```bash
npx firebase-tools emulators:start --only firestore --project demo-talkisam
```

In a second terminal, seed the emulator and run the API:

```bash
npm run seed:admin
npm run api
```

In a third terminal:

```bash
npm run dev
```

Open `http://localhost:5173/login/admin`. The emulator is empty again after restart unless you use its import/export options.
