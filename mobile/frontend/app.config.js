require('dotenv').config({ path: __dirname + '/.env' });

const dynamicPlugins = [
  [
    'react-native-maps',
    {
      androidGoogleMapsApiKey: process.env.GOOGLE_MAPS_API_KEY_ANDROID,
      iosGoogleMapsApiKey: process.env.GOOGLE_MAPS_API_KEY_IOS,
    },
  ],
  [
    '@react-native-google-signin/google-signin',
    {
      // Android uses GOOGLE_WEB_CLIENT_ID. The plugin still requires an iOS
      // URL scheme while evaluating an Android-only release configuration.
      iosUrlScheme: process.env.GOOGLE_IOS_URL_SCHEME || 'com.googleusercontent.apps.placeholder',
    },
  ],
  process.env.FACEBOOK_APP_ID && [
    'react-native-fbsdk-next',
    {
      appID: process.env.FACEBOOK_APP_ID,
      clientToken: process.env.FACEBOOK_CLIENT_TOKEN || '',
      displayName: 'InquiryExperts',
      scheme: `fb${process.env.FACEBOOK_APP_ID}`,
      isAutoInitEnabled: true,
      advertiserIDCollectionEnabled: false,
      autoLogAppEventsEnabled: false,
    },
  ],
].filter(Boolean);

const resolveExtraApiBaseUrl = () => {
  const raw = process.env.EXPO_PUBLIC_API_BASE_URL;
  if (!raw) return undefined;
  if (process.env.EAS_BUILD_PROFILE === 'production') {
    try {
      const parsed = new URL(raw);
      const isPrivate = /^(?:localhost|127\.|0\.0\.0\.0$|\[?::1\]?$|10\.|192\.168\.|169\.254\.|172\.(?:1[6-9]|2\d|3[01])\.)/i.test(parsed.hostname);
      if (parsed.protocol !== 'https:' || isPrivate) {
        return 'https://api.inquiry.business';
      }
    } catch {
      return 'https://api.inquiry.business';
    }
  }
  return raw;
};

module.exports = ({ config }) => {
  const apiBaseUrl = resolveExtraApiBaseUrl();
  return {
  ...config,
    extra: {
      ...config.extra,
      googleWebClientId: process.env.GOOGLE_WEB_CLIENT_ID || '',
      ...(apiBaseUrl
        ? { apiBaseUrl }
        : {}),
      ...(process.env.EAS_PROJECT_ID
        ? { eas: { projectId: process.env.EAS_PROJECT_ID } }
        : {}),
    },
    plugins: [...(config.plugins || []), ...dynamicPlugins],
  };
};
