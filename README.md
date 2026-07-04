# Intern Hub

Internship management app for Vidhi Maharashtra — Dashboard, Roster/People, Assignments,
Blog & Presentation review, Internship Lifecycle checklist, and AI-powered monthly
feedback summaries.

## Before you deploy: what changed from the Claude version

This app started as a Claude.ai artifact, which has its own built-in data storage and
AI features that only work inside Claude. To run as a real, independent website, two
things had to be swapped out:

1. **Data storage** — was `window.storage` (Claude-only), is now **Firebase Firestore**
   (free tier). This is why you need a Firebase project — see below.
2. **AI Monthly Summary feature** — was a built-in Claude API connection, is now a small
   serverless function (`/api/summarize.js`) that calls Anthropic's API using your own
   API key, kept safely on the server. This step is optional — skip it if you don't need
   AI summaries, the rest of the app works fine without it.

Everything else — every page, every feature, the whole design — is unchanged.

## What you need (both free to start)

- A [Firebase](https://console.firebase.google.com) account (required)
- An [Anthropic](https://console.anthropic.com) account with a small amount of API
  credit (optional, only for AI Monthly Summary — this is a paid API, unlike using
  Claude.ai itself; a coordinator running summaries for a few interns each month will
  cost well under a dollar)

## Step 1 — Create your Firebase project

1. Go to [console.firebase.google.com](https://console.firebase.google.com) and click
   **Add project**. Name it anything (e.g. "intern-hub"). You can decline Google
   Analytics, it's not needed.
2. Once created, click the **web icon (`</>`)** on the project overview page to register
   a web app. Give it any nickname and click **Register app**.
3. Firebase will show you a `firebaseConfig` object with values like `apiKey`,
   `authDomain`, etc. Keep this page open — you'll copy these into Vercel in Step 4.
4. In the left sidebar, go to **Build > Firestore Database**, click **Create database**,
   choose a location close to your users, and start in **test mode** for now (we'll
   tighten the rules next).
5. Go to the **Rules** tab of Firestore and replace the contents with:

   ```
   rules_version = '2';
   service cloud.firestore {
     match /databases/{database}/documents {
       match /internHubData/{document} {
         allow read, write: if true;
       }
     }
   }
   ```

   **Read this carefully:** this rule allows anyone who has your app's link to read and
   write all of its data — there's no server checking who's asking. That matches how the
   app already works (its own login screen is a "soft" gate, not real server-enforced
   security, as covered when this app was built). If that's a problem for your use case,
   real Firestore security rules tied to Firebase Authentication are the fix, but that's
   a bigger change than this deployment covers.

## Step 2 — (Optional) Get an Anthropic API key

Only needed for the AI Monthly Summary feature.

1. Go to [console.anthropic.com/settings/keys](https://console.anthropic.com/settings/keys)
2. Create a key and copy it somewhere safe — you won't be able to see it again.
3. Add a small amount of credit to the account under **Billing**.

If you skip this, the rest of the app works normally — the AI Summary page will just
show an error if someone tries to use it.

## Step 3 — Push this project to GitHub

1. Create a new repository on [github.com](https://github.com/new) (public or private,
   either works).
2. Upload this entire folder's contents to that repository (drag-and-drop on GitHub's
   web upload page works fine — you don't need to use git commands if you don't want to).

## Step 4 — Deploy on Vercel

1. Go to [vercel.com](https://vercel.com), sign up/log in (you can use your GitHub
   account), and click **Add New > Project**.
2. Import the GitHub repository you just created. Vercel will auto-detect it as a Vite
   project — you don't need to change any build settings.
3. Before clicking Deploy, open **Environment Variables** and add these, one at a time
   (names must match exactly):

   | Name | Value |
   |---|---|
   | `VITE_FIREBASE_API_KEY` | from your Firebase config |
   | `VITE_FIREBASE_AUTH_DOMAIN` | from your Firebase config |
   | `VITE_FIREBASE_PROJECT_ID` | from your Firebase config |
   | `VITE_FIREBASE_STORAGE_BUCKET` | from your Firebase config |
   | `VITE_FIREBASE_MESSAGING_SENDER_ID` | from your Firebase config |
   | `VITE_FIREBASE_APP_ID` | from your Firebase config |
   | `ANTHROPIC_API_KEY` | from Step 2 (optional — skip if not using AI Summary) |

4. Click **Deploy**. After a minute or two you'll get a live URL like
   `intern-hub-yourname.vercel.app` — this is now your own site, fully independent of
   Claude.

## First time opening the deployed site

Nobody exists yet, so the first person to open the Coordinator login will be prompted
to create the first Coordinator account. From there, use **People** to add Team Members
and Interns.

Login currently has no password/passcode requirement (this was intentionally turned off
for easy team testing) — anyone with the link can act as anyone on the roster. Say the
word if/when you want that turned back on before real interns start using it; the
underlying password-hashing code is already in the app, just switched off, so
re-enabling it is a small change rather than a rebuild.

## Costs to expect

- **Firebase**: free Spark plan covers this app's usage comfortably for a small
  internship program (roughly 10 interns, a handful of staff). You'll only need to pay
  if usage grows substantially.
- **Vercel**: free Hobby plan is enough for this.
- **Anthropic**: pay-as-you-go, only if you use AI Monthly Summary. Typically a few
  cents per summary generated.

## If something doesn't work

The most common issue is a typo in an environment variable name or value — double-check
the Firebase values match exactly, redeploy, and check the browser console (right-click
> Inspect > Console) for error messages, which will usually say directly what's missing.
