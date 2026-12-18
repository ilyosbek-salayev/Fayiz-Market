// Public identifiers of the customer web app in the owner's Firebase project. They ship in every page and give no right to send
// messages or read data (that needs the service account, which exists only as a Worker secret). No Analytics.
export const firebaseConfig = {
  apiKey: 'AIzaSyC8ZykJt29rypKl9RmkhwYCiHd9BM35f4k',
  authDomain: 'fayz-market.firebaseapp.com',
  projectId: 'fayz-market',
  messagingSenderId: '73934499652',
  appId: '1:73934499652:web:b0b3be61d57ad2c353f111',
};
/** Public key of Firebase Console → Cloud Messaging → Web Push certificates. Empty = the SDK's shared default key (tests only). */
export const VAPID_PUBLIC_KEY = '';
