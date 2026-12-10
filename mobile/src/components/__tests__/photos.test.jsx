// Post photos: frame sizing, no cropping, backdrop, swiping, viewer, feed card.
import "react-native-gesture-handler/jestSetup";
import React from "react";
import { Modal } from "react-native";
import { act, create } from "react-test-renderer";
import { State } from "react-native-gesture-handler";
import { fireGestureHandler, getByGestureTestId } from "react-native-gesture-handler/jest-utils";
import { PhotoCarousel } from "../PhotoCarousel";
import { FeedCard } from "../Home/FeedCard";
import { frameRatio, needsBackdrop } from "@/utils/photoFrame";
import { SCREEN_W } from "../Home/constants";

// Reanimated needs a native runtime; this stand-in runs callbacks on the JS side.
jest.mock("react-native-reanimated", () => {
  const { useRef } = require("react");
  return {
    __esModule: true,
    default: { View: "AnimatedView", createAnimatedComponent: (c) => c },
    runOnJS: (fn) => fn,
    useSharedValue: (value) => useRef({ value }).current, // stable, like the real one
    useAnimatedStyle: () => ({}),
    withTiming: (value) => value,
    useEvent: () => () => {},
  };
});
jest.mock("expo-image", () => ({ Image: "ExpoImage" }));
jest.mock("@/components/ZoomablePhoto", () => ({ ZoomablePhoto: "ZoomablePhoto" }));
jest.mock("lucide-react-native", () => new Proxy({}, { get: (_t, name) => (name === "__esModule" ? false : "Icon") }));
jest.mock("expo-router", () => ({ useRouter: () => ({ push: jest.fn() }) }));
jest.mock("../Home/CardHeader", () => ({ CardHeader: "CardHeader" }));
jest.mock("../Home/ActivityHeadline", () => ({ ActivityHeadline: "ActivityHeadline" }));
jest.mock("../Home/ReactionBar", () => ({ ReactionBar: "ReactionBar" }));

const PORTRAIT = [750, 1000];
const LANDSCAPE = [1600, 900];
const SQUARE = [1000, 1000];
let seq = 0;
// Fresh URLs per test: sizes are remembered per URL.
const urls = (n) => Array.from({ length: n }, () => `https://img.test/${++seq}.jpg`);

const render = (element) => {
  let tree;
  act(() => {
    tree = create(element);
  });
  return tree;
};
const hosts = (tree, testID) => tree.root.findAll((n) => n.props.testID === testID && typeof n.type === "string");
const images = (tree) => tree.root.findAll((n) => n.type === "ExpoImage" && n.props.testID === "photo");
const strip = (tree, id = "photo-strip") => tree.root.findAll((n) => n.props.testID === id && n.props.onScroll)[0];
const height = (tree) => strip(tree).props.style.height;
const load = (tree, uri, [width, h]) =>
  act(() => {
    images(tree).find((n) => n.props.source.uri === uri).props.onLoad({ source: { width, height: h } });
  });
const swipeTo = (tree, i, id) =>
  act(() => {
    strip(tree, id).props.onScroll({ nativeEvent: { contentOffset: { x: i * SCREEN_W } } });
  });
const activeDot = (tree) => {
  const dots = tree.root.findAll((n) => /^dot/.test(n.props.testID || "") && typeof n.type === "string");
  return [dots.findIndex((d) => d.props.testID === "dot-active"), dots.length];
};
const text = (tree) =>
  tree.root
    .findAll((n) => n.type === "Text")
    .map((n) => [].concat(n.props.children).join(""));
const tap = (tree, label) =>
  act(() => {
    tree.root.findAll((n) => n.props.accessibilityLabel === label && n.props.onPress)[0].props.onPress();
  });

test("frame ratio is limited to 4:5 and 1.91:1", () => {
  expect(frameRatio(3 / 4)).toBeCloseTo(0.8);
  expect(frameRatio(9 / 16)).toBeCloseTo(0.8);
  expect(frameRatio(1)).toBe(1);
  expect(frameRatio(16 / 9)).toBeCloseTo(16 / 9);
  expect(frameRatio(3)).toBeCloseTo(1.91);
  expect(frameRatio(undefined)).toBe(1);
  expect(needsBackdrop(1, 1)).toBe(false);
  expect(needsBackdrop(3 / 4, 0.8)).toBe(true);
});

test("3 photos (3:4, 16:9, 1:1): frame from the first, nothing cropped, blur only where needed", () => {
  const list = urls(3);
  const tree = render(<PhotoCarousel urls={list} />);
  load(tree, list[0], PORTRAIT);
  load(tree, list[1], LANDSCAPE);
  const frame = Math.round(SCREEN_W / 0.8);
  expect(height(tree)).toBe(frame);
  expect(images(tree).every((n) => n.props.contentFit === "contain")).toBe(true);
  expect(hosts(tree, "photo-backdrop")).toHaveLength(2);
  expect(activeDot(tree)).toEqual([0, 3]);

  swipeTo(tree, 1);
  expect(activeDot(tree)).toEqual([1, 3]);
  expect(height(tree)).toBe(frame); // the card does not jump
  swipeTo(tree, 2);
  load(tree, list[2], SQUARE);
  expect(activeDot(tree)).toEqual([2, 3]);
  expect(height(tree)).toBe(frame);
});

test("a photo that fills the frame gets no blur", () => {
  const list = urls(1);
  const tree = render(<PhotoCarousel urls={list} />);
  load(tree, list[0], SQUARE);
  expect(height(tree)).toBe(Math.round(SCREEN_W));
  expect(hosts(tree, "photo-backdrop")).toHaveLength(0);
});

test("1 photo has no dots; 5 photos load lazily", () => {
  const one = render(<PhotoCarousel urls={urls(1)} />);
  expect(activeDot(one)).toEqual([-1, 0]);
  expect(strip(one).props.scrollEnabled).toBe(false);

  const five = render(<PhotoCarousel urls={urls(5)} />);
  expect(activeDot(five)).toEqual([0, 5]);
  expect(images(five)).toHaveLength(2);
  swipeTo(five, 2);
  expect(images(five)).toHaveLength(3);
});

test("no photos renders nothing", () => {
  expect(render(<PhotoCarousel urls={[]} />).toJSON()).toBeNull();
  expect(render(<PhotoCarousel urls={null} />).toJSON()).toBeNull();
});

test("viewer opens on the tapped photo, swipes with a counter, and returns to that photo", () => {
  const tree = render(<PhotoCarousel urls={urls(3)} />);
  expect(tree.root.findAllByType(Modal)).toHaveLength(0);
  swipeTo(tree, 1);
  tap(tree, "Open photo 2 of 3");
  expect(text(tree)).toContain("2 / 3");
  swipeTo(tree, 2, "viewer-strip");
  expect(text(tree)).toContain("3 / 3");
  tap(tree, "Close photo");
  expect(tree.root.findAllByType(Modal)).toHaveLength(0);
  expect(activeDot(tree)).toEqual([2, 3]);
});

test("viewer closes on Android back and on a swipe down, not on a short drag", () => {
  const tree = render(<PhotoCarousel urls={urls(3)} />);
  tap(tree, "Open photo 1 of 3");
  act(() => tree.root.findByType(Modal).props.onRequestClose());
  expect(tree.root.findAllByType(Modal)).toHaveLength(0);

  const drag = (translationY) =>
    act(() => {
      fireGestureHandler(getByGestureTestId("viewer-swipe-down"), [
        { state: State.BEGAN, translationY: 0, velocityY: 0 },
        { state: State.ACTIVE, translationY: 20, velocityY: 0 },
        { translationY, velocityY: 0 },
        { state: State.END, translationY, velocityY: 0 },
      ]);
      jest.runAllTimers();
    });
  jest.useFakeTimers();
  tap(tree, "Open photo 1 of 3");
  drag(40);
  expect(tree.root.findAllByType(Modal)).toHaveLength(1);
  drag(300);
  expect(tree.root.findAllByType(Modal)).toHaveLength(0);
  jest.useRealTimers();
});

const card = (post) =>
  render(<FeedCard post={post} onReact={() => {}} onLongReact={() => {}} onComment={() => {}} onShare={() => {}} />);
const base = {
  id: 1,
  post_type: "review",
  course_name: "Kingsbarns Golf Links",
  course_county: "Fife",
  course_country: "Scotland",
  rating: 4.6,
  review_text: "Superb.",
  course_image_url: "https://img.test/club.jpg",
};

test("feed card with photos: edge to edge, photos above name and large score, no club image", () => {
  const photos = urls(3);
  const tree = card({ ...base, photo_urls: photos });
  const root = tree.root.findAll((n) => n.type === "View")[0];
  expect(root.props.style).toMatchObject({ marginHorizontal: 0, borderRadius: 0 });
  const json = JSON.stringify(tree.toJSON());
  expect(json.indexOf('"photo-strip"')).toBeLessThan(json.indexOf('"children":["Kingsbarns Golf Links"]'));
  expect(tree.root.findAll((n) => n.type === "ExpoImage" && n.props.source?.uri === base.course_image_url)).toHaveLength(0);
  expect(text(tree)).toContain("4.6");
  expect(tree.root.findAll((n) => n.props.accessibilityLabel === "Rated 4.6 out of 5").length).toBeGreaterThan(0);
});

test("feed card without photos stays compact and unchanged", () => {
  const tree = card({ ...base, course_image_url: null, photo_urls: [] });
  expect(tree.root.findAll((n) => n.type === "View")[0].props.style).toMatchObject({ marginHorizontal: 14, borderRadius: 20 });
  expect(hosts(tree, "photo-strip")).toHaveLength(0);
  expect(tree.root.findAll((n) => n.type === "ExpoImage")).toHaveLength(0);
});

test("round posts and standalone photo posts use the same carousel", () => {
  const [only] = urls(1);
  expect(strip(card({ ...base, post_type: "played_course", primary_photo: only, photo_urls: [] }))).toBeTruthy();
  expect(strip(card({ ...base, post_type: "photos", photo_urls: urls(2) }))).toBeTruthy();
});
