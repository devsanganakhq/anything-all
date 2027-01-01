// Default course image: built-in until the owner uploads one, then cached.
import React from "react";
import { act, create } from "react-test-renderer";
import AsyncStorage from "@react-native-async-storage/async-storage";

jest.mock("@react-native-async-storage/async-storage", () =>
  require("@react-native-async-storage/async-storage/jest/async-storage-mock"),
);
jest.mock("expo-image", () => ({ Image: "ExpoImage" }));

process.env.EXPO_PUBLIC_BASE_URL = "https://api.test";
const flush = () => act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
const reply = (url) => ({ ok: true, json: async () => ({ defaultCourseImage: { url } }) });

test("placeholder follows the server setting and survives being offline", async () => {
  global.fetch = jest.fn(async () => reply("/api/branding/image?v=7"));
  const { CourseImagePlaceholder, DEFAULT_COURSE_BANNER } = require("../CourseImagePlaceholder");
  const { refreshBranding } = require("@/utils/branding");
  let tree;
  act(() => {
    tree = create(<CourseImagePlaceholder />);
  });
  const source = () => tree.root.find((n) => n.type === "ExpoImage" && n.props.testID === "brand-image").props.source;
  await flush();
  const remote = { uri: "https://api.test/api/branding/image?v=7" };
  expect(source()).toEqual(remote);
  expect(await AsyncStorage.getItem("hl.defaultCourseImage")).toBe(remote.uri);

  global.fetch = jest.fn(async () => {
    throw new Error("offline");
  });
  await act(() => refreshBranding());
  expect(source()).toEqual(remote); // kept

  global.fetch = jest.fn(async () => reply(null)); // owner restored the original
  await act(() => refreshBranding());
  expect(source()).toEqual(DEFAULT_COURSE_BANNER);

  global.fetch = jest.fn(async () => reply("/api/branding/image?v=9"));
  await act(() => refreshBranding());
  act(() => tree.root.find((n) => n.type === "ExpoImage" && n.props.testID === "brand-image").props.onError()); // image fails to load
  expect(source()).toEqual(DEFAULT_COURSE_BANNER);
});
