import React from "react";
import { View, Text } from "react-native";
import { Trophy } from "lucide-react-native";
import { Colors, Radius } from "@/constants/theme";

export function MilestoneBlock({ post, md }) {
  return (
    <View
      style={{
        marginHorizontal: 12,
        marginBottom: 12,
        backgroundColor: Colors.green,
        borderRadius: 18,
        borderWidth: 1,
        borderColor: "rgba(201, 168, 76, 0.42)",
        padding: 16,
        flexDirection: "row",
        alignItems: "center",
        gap: 14,
      }}
    >
      <View
        style={{
          width: 54,
          height: 54,
          borderRadius: 27,
          backgroundColor: "rgba(201, 168, 76, 0.16)",
          borderWidth: 1.5,
          borderColor: Colors.gold,
          justifyContent: "center",
          alignItems: "center",
        }}
      >
        <Trophy color={Colors.gold} size={24} strokeWidth={1.8} />
      </View>
      <View style={{ flex: 1 }}>
        <Text
          style={{
            fontSize: 9.5,
            fontWeight: "800",
            letterSpacing: 1.8,
            color: Colors.gold,
            marginBottom: 3,
          }}
        >
          MILESTONE
        </Text>
        <Text
          style={{
            fontSize: 22,
            fontWeight: "700",
            fontStyle: "italic",
            color: Colors.ivory,
            lineHeight: 26,
          }}
        >
          {md.milestone_count || md.count || "Clubhouse Milestone"}
        </Text>
        <Text
          style={{
            fontSize: 13,
            color: "rgba(245, 241, 235, 0.78)",
            marginTop: 2,
          }}
        >
          {md.headline || "courses played"}
        </Text>
      </View>
    </View>
  );
}
