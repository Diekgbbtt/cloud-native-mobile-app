// Prevent expo winter runtime's lazy getters from firing after Jest tears down
// its module registry. These getters are installed by installGlobal() and can
// be triggered during garbage collection / teardown, causing:
//   "You are trying to import a file outside of the scope of the test code"
//
// Eagerly evaluate all lazy globals that reference external packages so the
// require() calls happen during setup, not teardown.

jest.mock('expo/src/winter/ImportMetaRegistry', () => ({
  ImportMetaRegistry: { url: null },
}));

jest.mock('@react-native-google-signin/google-signin', () => ({
  GoogleSignin: {
    configure: jest.fn(),
    hasPlayServices: jest.fn().mockResolvedValue(true),
    signIn: jest.fn().mockResolvedValue({ data: { idToken: 'mock-google-token', user: { email: 'test@gmail.com' } } }),
    signOut: jest.fn().mockResolvedValue(null),
    isSignedIn: jest.fn().mockResolvedValue(false),
  },
  statusCodes: {
    SIGN_IN_CANCELLED: 'SIGN_IN_CANCELLED',
    IN_PROGRESS: 'IN_PROGRESS',
    PLAY_SERVICES_NOT_AVAILABLE: 'PLAY_SERVICES_NOT_AVAILABLE',
  },
}));

jest.mock('@ungap/structured-clone', () => ({
  default: (value) => JSON.parse(JSON.stringify(value)),
}));

