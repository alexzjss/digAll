# digAll mobile

The Expo Router client for digAll. App routes and screens live in `src/app`; shared feed, social, and retention logic comes from `@digall/core`.

## Local development

From the monorepo root, install dependencies and copy the environment template:

```bash
npm install
cp apps/mobile/.env.example apps/mobile/.env
npm run start -w apps/mobile
```

Set the Supabase URL and anon key for your local or hosted project. `EXPO_PUBLIC_API_URL` must point to the web API; use a host-reachable address for physical devices and `10.0.2.2` for the standard Android emulator.

```bash
npm run typecheck -w apps/mobile
npm run lint -w apps/mobile
```

## Device push notifications

Push-token registration requires the app to be linked to an EAS project and `extra.eas.projectId` set in the Expo app config. Add the project ID to `app.json` after creating or linking the EAS project. If it is missing, the app safely skips device token registration.
