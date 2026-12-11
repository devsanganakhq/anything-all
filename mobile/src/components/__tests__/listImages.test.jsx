// List cards: own image, default image, whole image, and the existing card text.
import React from "react";
import { act, create } from "react-test-renderer";
import { CuratedLists } from "../CuratedLists";
import { BrandImage, DEFAULT_BRAND_IMAGE } from "../BrandImage";
import { refreshBranding } from "@/utils/branding";

jest.mock("@react-native-async-storage/async-storage", () =>
  require("@react-native-async-storage/async-storage/jest/async-storage-mock"),
);
jest.mock("expo-image", () => ({ Image: "ExpoImage" }));
jest.mock("lucide-react-native", () => new Proxy({}, { get: (_t, name) => (name === "__esModule" ? false : "Icon") }));
jest.mock("expo-router", () => ({ useRouter: () => ({ push: jest.fn() }) }));
let mockLists = [];
jest.mock("@tanstack/react-query", () => ({
  useQuery: () => ({ data: { lists: mockLists }, isLoading: false, isError: false, refetch: jest.fn() }),
}));

process.env.EXPO_PUBLIC_BASE_URL = "https://api.test";
const serverDefault = (url) => {
  global.fetch = jest.fn(async () => ({ ok: true, json: async () => ({ defaultListingImage: { url } }) }));
};
const flush = () => act(async () => new Promise((resolve) => setTimeout(resolve, 0)));
const card = { played: 0, total: 14, started: 11 };
const pictures = (tree) => tree.root.findAll((n) => n.type === "ExpoImage" && n.props.testID === "brand-image");
const text = (tree) => tree.root.findAll((n) => n.type === "Text").map((n) => [].concat(n.props.children).join(""));

test("each card shows its own image or the default, whole, with the existing text", async () => {
  serverDefault(null);
  mockLists = [
    { ...card, id: 1, title: "Own", has_image: true, image_url: "/api/branding/image?v=5" },
    { ...card, id: 2, title: "Default", has_image: false, image_url: "/default-listing-image.jpg" },
  ];
  let tree;
  act(() => {
    tree = create(<CuratedLists scrollable />);
  });
  await flush();
  expect(pictures(tree).map((p) => p.props.source)).toEqual([
    { uri: "https://api.test/api/branding/image?v=5" },
    DEFAULT_BRAND_IMAGE,
  ]);
  expect(pictures(tree).every((p) => p.props.contentFit === "contain")).toBe(true);
  expect(text(tree)).toEqual(expect.arrayContaining(["0 / 14 courses played", "11 golfers started", "No score yet"]));
});

test("each place uses its own image and Fit or Fill", async () => {
  global.fetch = jest.fn(async () => ({
    ok: true,
    json: async () => ({
      defaultListingImage: { url: null },
      slots: { club_header: { url: "/api/branding/image?v=21", fit: "cover" }, course_card: { url: null, fit: "contain" } },
    }),
  }));
  await act(() => refreshBranding());
  let tree;
  act(() => {
    tree = create(
      <>
        <BrandImage slot="club_header" />
        <BrandImage slot="course_card" />
      </>,
    );
  });
  expect(pictures(tree).map((p) => [p.props.source, p.props.contentFit])).toEqual([
    [{ uri: "https://api.test/api/branding/image?v=21" }, "cover"],
    [DEFAULT_BRAND_IMAGE, "contain"],
  ]);
});

test("a changed default reaches list cards and course placeholders; a broken image falls back", async () => {
  const uploaded = "/api/branding/image?v=9";
  serverDefault(uploaded);
  await act(() => refreshBranding());
  let tree;
  act(() => {
    tree = create(
      <>
        <BrandImage list={{ has_image: false, image_url: uploaded }} />
        <BrandImage />
        <BrandImage list={{ has_image: true, image_url: "/api/branding/image?v=5" }} />
      </>,
    );
  });
  const uri = { uri: "https://api.test/api/branding/image?v=9" };
  expect(pictures(tree).map((p) => p.props.source)).toEqual([uri, uri, { uri: "https://api.test/api/branding/image?v=5" }]);

  // The list's own image fails to load: the default takes its place, then the built-in one.
  act(() => pictures(tree)[2].props.onError());
  expect(pictures(tree)[2].props.source).toEqual(uri);
  act(() => pictures(tree)[2].props.onError());
  expect(pictures(tree)[2].props.source).toEqual(DEFAULT_BRAND_IMAGE);
});
