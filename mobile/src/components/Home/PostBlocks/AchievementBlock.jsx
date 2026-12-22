import React from "react";
import { View, Text } from "react-native";
import { Award } from "lucide-react-native";
import { Colors } from "@/constants/theme";

export function AchievementBlock({ post, md }) {
  return (
    <View
      style={{
        marginHorizontal: 12,
        marginBottom: 12,
        borderRadius: 18,
        overflow: "hidden",
        backgroundColor: Colors.green,
        borderWidth: 1,
        borderColor: "rgba(201, 168, 76, 0.45)",
        padding: 18,
      }}
    >
      <View style={{ flexDirection: "row", alignItems: "center", gap: 15 }}>
        <View
          style={{
            width: 58,
            height: 58,
            borderRadius: 29,
            backgroundColor: "rgba(201, 168, 76, 0.16)",
            borderWidth: 2,
            borderColor: Colors.gold,
            justifyContent: "center",
            alignItems: "center",
          }}
        >
          <Award color={Colors.gold} size={27} strokeWidth={1.7} />
        </View>
        <View style={{ flex: 1 }}>
          <Text
            style={{
              fontSize: 9.5,
              fontWeight: "800",
              letterSpacing: 1.9,
              color: Colors.gold,
              marginBottom: 4,
            }}
          >
            ACHIEVEMENT UNLOCKED
          </Text>
          <Text
            style={{
              fontSize: 19,
              fontWeight: "400",
              fontStyle: "italic",
              color: Colors.ivory,
              lineHeight: 24,
            }}
          >
            {md.achievement_name || "New Achievement"}
          </Text>
          {md.achievement_desc && (
            <Text
              style={{
                fontSize: 12.5,
                color: "rgba(245, 241, 235, 0.72)",
                marginTop: 4,
                lineHeight: 18,
              }}
            >
              {md.achievement_desc}
            </Text>
          )}
        </View>
      </View>
    </View>
  );
}
