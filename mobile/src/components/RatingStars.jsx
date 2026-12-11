import React from "react";
import { View } from "react-native";
import { Star } from "lucide-react-native";
import { Colors } from "@/constants/theme";

const EMPTY_STAR = "#D3CEC4";

/**
 * Fractional star rating (#26): 4.6 → four gold stars, the fifth 60% gold
 * from the left and 40% grey. Never rounds. Numeric strings from the API
 * ("4.60") are accepted.
 */
export function RatingStars({
  rating,
  size = 15,
  color = Colors.gold,
  emptyColor = EMPTY_STAR,
  gap = 3,
}) {
  const value = Math.min(5, Math.max(0, Number(rating) || 0));
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={`${value.toFixed(1)} out of 5 stars`}
      style={{ flexDirection: "row", gap }}
    >
      {[0, 1, 2, 3, 4].map((i) => {
        const fill = Math.min(1, Math.max(0, value - i));
        return (
          <View key={i} style={{ width: size, height: size }}>
            <Star size={size} color={emptyColor} fill={emptyColor} strokeWidth={1.2} />
            {fill > 0 ? (
              <View
                style={{
                  position: "absolute",
                  left: 0,
                  top: 0,
                  width: size * fill,
                  height: size,
                  overflow: "hidden",
                }}
              >
                <Star size={size} color={color} fill={color} strokeWidth={1.2} />
              </View>
            ) : null}
          </View>
        );
      })}
    </View>
  );
}
