import React from "react";
import { View, Text, TouchableOpacity, ScrollView } from "react-native";
import { Bell } from "lucide-react-native";
import { Colors, Spacing, Radius, Shadow } from "@/constants/theme";
import { FILTERS } from "./constants";

export function FeedHeader({
  insets,
  greeting,
  firstName,
  filter,
  onFilterChange,
  onNotificationsPress,
  hasUnread,
}) {
  return (
    <View
      style={{
        paddingTop: insets.top + 8,
        backgroundColor: Colors.ivory,
        borderBottomWidth: 1,
        borderBottomColor: Colors.border,
      }}
    >
      {/* Editorial Masthead row */}
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          paddingHorizontal: Spacing.screenH,
          paddingBottom: 14,
        }}
      >
        <View style={{ flex: 1, paddingRight: 12 }}>
          <Text
            style={{
              fontSize: 10,
              fontWeight: "700",
              letterSpacing: 2.2,
              color: Colors.gold,
              marginBottom: 4,
            }}
          >
            HEATHLAND LINKS
          </Text>
          <Text
            numberOfLines={1}
            adjustsFontSizeToFit
            style={{
              fontSize: 25,
              fontWeight: "300",
              fontStyle: "italic",
              color: Colors.textPrimary,
              lineHeight: 30,
            }}
          >
            {greeting},{" "}
            <Text style={{ fontWeight: "700", color: Colors.green }}>
              {firstName ? `${firstName}.` : " "}
            </Text>
          </Text>
        </View>
        <TouchableOpacity
          onPress={onNotificationsPress}
          activeOpacity={0.75}
          accessibilityRole="button"
          accessibilityLabel="Notifications"
          style={{
            width: 44,
            height: 44,
            borderRadius: 22,
            backgroundColor: Colors.white,
            borderWidth: 1,
            borderColor: Colors.border,
            justifyContent: "center",
            alignItems: "center",
            ...Shadow.card,
          }}
        >
          <Bell color={Colors.green} size={19} strokeWidth={1.85} />
          {hasUnread ? (
            <View
              style={{
                position: "absolute",
                top: 9,
                right: 9,
                width: 9,
                height: 9,
                borderRadius: 4.5,
                backgroundColor: Colors.gold,
                borderWidth: 1.5,
                borderColor: Colors.white,
              }}
            />
          ) : null}
        </TouchableOpacity>
      </View>

      {/* Filter pills */}
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={{ flexGrow: 0 }}
        contentContainerStyle={{
          paddingHorizontal: Spacing.screenH,
          paddingBottom: 12,
          gap: 8,
        }}
      >
        {FILTERS.map((f) => {
          const active = filter === f.key;
          return (
            <TouchableOpacity
              key={f.key}
              onPress={() => onFilterChange(f.key)}
              activeOpacity={0.75}
              style={{
                paddingHorizontal: 16,
                paddingVertical: 8,
                borderRadius: Radius.pill,
                backgroundColor: active ? Colors.green : Colors.white,
                borderWidth: 1,
                borderColor: active ? Colors.green : Colors.border,
                ...(active ? Shadow.card : {}),
              }}
            >
              <Text
                style={{
                  fontSize: 10.5,
                  fontWeight: "700",
                  letterSpacing: 1.1,
                  color: active ? Colors.ivory : Colors.textSecondary,
                }}
              >
                {f.label.toUpperCase()}
              </Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>
    </View>
  );
}
