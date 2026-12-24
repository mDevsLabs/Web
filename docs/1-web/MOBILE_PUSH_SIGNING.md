# Push natif mobile et signature iOS / Android pour May

Ce document décrit la configuration requise pour activer les notifications push
natives urgentes de May sur iOS (APNs) et Android (FCM) ainsi que la signature
des builds mobiles en CI.

## 1. Principe de sécurité des notifications May

- **Urgent uniquement** : seules les approbations urgentes, alertes sécurité ou
  permissions élargies de plugins, tâches explicitement urgentes et rattrapages
  après absence déclenchent un push.
- **Zéro contenu de fil** : la charge utile push ne transporte jamais de texte
  de conversation — uniquement un libellé générique et un lien profond
  authentifié (`/may?approval=:id` ou `/may?message=:id`).
- **Approbation sécurisée** : toucher une notification ouvre toujours la carte
  d'approbation dans `/may` après authentification ; aucune approbation n'est
  jamais validée à l'aveugle depuis l'écran verrouillé.
- **Repli Web Push** : en l'absence des secrets APNs/FCM, les notifications
  urgentes continuent de fonctionner via Web Push (`VAPID_*`) et la cloche
  in-app.

## 2. Secrets serveur (Production)

### Apple APNs (HTTP/2 JWT ES256)
1. Créer une clé APNs (`.p8`) dans Apple Developer Portal (`Certificates, Identifiers & Profiles -> Keys`).
2. Activer la capacité **Push Notifications** sur l'App ID `app.mai.officiel.mobile`.
3. Renseigner dans les variables d'environnement de production :
   - `APNS_KEY_ID` : identifiant à 10 caractères de la clé `.p8`
   - `APNS_TEAM_ID` : Team ID Apple Developer
   - `APNS_BUNDLE_ID` : `app.mai.officiel.mobile`
   - `APNS_PRIVATE_KEY` : contenu PEM de la clé `.p8` (retours à la ligne échappés `\n`)
   - `APNS_USE_SANDBOX` : `false` en production (`true` en TestFlight/dev sandbox si besoin)

### Firebase Cloud Messaging (FCM HTTP v1)
1. Créer une app Android `app.mai.officiel.mobile` dans Firebase Console et télécharger `google-services.json`.
2. Générer une clé privée de compte de service (`Project Settings -> Service Accounts`).
3. Renseigner dans les variables d'environnement de production :
   - `FCM_PROJECT_ID`
   - `FCM_CLIENT_EMAIL`
   - `FCM_PRIVATE_KEY` (retours à la ligne échappés `\n`)

## 3. Signature mobile en CI (`.github/workflows/build.yml`)

Pour passer des artefacts non signés actuels aux builds signés distribuables :
- **Android** : ajouter les secrets GitHub `ANDROID_KEYSTORE_BASE64`,
  `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD` et
  `ANDROID_GOOGLE_SERVICES_JSON_BASE64` (déposé dans `apps/mobile/android/app/google-services.json` avant `gradlew assembleRelease`).
- **iOS** : ajouter les secrets GitHub `IOS_CERTIFICATE_P12_BASE64`,
  `IOS_CERTIFICATE_PASSWORD`, `IOS_PROVISIONING_PROFILE_BASE64` et
  `APP_STORE_CONNECT_API_KEY` (TestFlight / App Store).
