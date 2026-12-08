/**
 * The website's HL monogram, faded, for the corner of dark green cards.
 * The card it sits in needs `overflow: "hidden"`.
 */
import React from "react";
import { View, Image } from "react-native";

const MONOGRAM = require("../../assets/images/hl-monogram.png");
const RATIO = 344 / 400;

export function HLWatermark({ width = 150, top = 4, right = 4 }) {
  return (
    <View
      pointerEvents="none"
      style={{ position: "absolute", top, right, opacity: 0.13 }}
    >
      <Image
        source={MONOGRAM}
        resizeMode="contain"
        style={{ width, height: width * RATIO }}
      />
    </View>
  );
}
