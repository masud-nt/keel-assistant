/* Libraries that draw with native code bring their own stand-ins for tests. */
jest.mock("react-native-worklets", () => require("react-native-worklets/lib/module/mock"));
jest.mock("react-native-reanimated", () => require("react-native-reanimated/mock"));
jest.mock("react-native-keyboard-controller", () => require("react-native-keyboard-controller/jest"));
require("react-native-gesture-handler/jestSetup");
