/**
 * Shown when someone without premium taps "+" on Communities. There is nothing
 * to buy yet: it only says the feature is coming.
 */
import React from "react";
import { View, Text, ScrollView, TouchableOpacity } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { Crown, X, Users, ShieldCheck, Lock } from "lucide-react-native";
import { Colors, Spacing, Radius, Shadow } from "@/constants/theme";
import { HLWatermark } from "@/components/HLWatermark";

const FEATURES = [
  {
    Icon: Users,
    title: "Start your own community",
    text: "Bring together your society, club or golfing friends.",
  },
  {
    Icon: ShieldCheck,
    title: "Be the host",
    text: "Set the rules and look after the conversation.",
  },
  {
    Icon: Lock,
    title: "Public or private",
    text: "Open it to every golfer, or keep it to your circle.",
  },
];

const GOLD_LINE = "rgba(201, 168, 76, 0.38)";
const IVORY_SOFT = "rgba(245, 241, 235, 0.72)";

export default function PremiumScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const close = () =>
    router.canGoBack() ? router.back() : router.replace("/(tabs)/communities");

  return (
    <View style={{ flex: 1, backgroundColor: Colors.green }}>
      <StatusBar style="light" />
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{
          flexGrow: 1,
          paddingTop: insets.top + 12,
          paddingBottom: insets.bottom + 20,
          paddingHorizontal: Spacing.screenH,
        }}
      >
        <TouchableOpacity
          onPress={close}
          accessibilityRole="button"
          accessibilityLabel="Close"
          style={{
            alignSelf: "flex-end",
            width: 36,
            height: 36,
            borderRadius: 18,
            backgroundColor: "rgba(245, 241, 235, 0.1)",
            justifyContent: "center",
            alignItems: "center",
            marginBottom: 16,
          }}
        >
          <X color={Colors.ivory} size={18} strokeWidth={1.8} />
        </TouchableOpacity>

        {/* Framed card, in the style of the passport booklet */}
        <View
          style={{
            borderRadius: Radius.xl,
            borderWidth: 1,
            borderColor: GOLD_LINE,
            paddingHorizontal: 22,
            paddingVertical: 28,
            overflow: "hidden",
          }}
        >
          <HLWatermark width={190} top={8} right={8} />

          <View style={{ alignItems: "center" }}>
            <View
              style={{
                width: 72,
                height: 72,
                borderRadius: 36,
                borderWidth: 2,
                borderColor: Colors.gold,
                backgroundColor: Colors.goldLight,
                justifyContent: "center",
                alignItems: "center",
              }}
            >
              <Crown color={Colors.gold} size={32} strokeWidth={1.6} />
            </View>

            <View
              style={{
                backgroundColor: Colors.gold,
                borderRadius: Radius.pill,
                paddingHorizontal: 14,
                paddingVertical: 4,
                marginTop: 16,
              }}
            >
              <Text
                style={{
                  fontSize: 10,
                  fontWeight: "800",
                  letterSpacing: 2,
                  color: Colors.green,
                }}
              >
                PREMIUM
              </Text>
            </View>

            <Text
              style={{
                fontSize: 28,
                fontWeight: "300",
                fontStyle: "italic",
                color: Colors.ivory,
                textAlign: "center",
                marginTop: 14,
              }}
            >
              Create a Community
            </Text>
            <Text
              style={{
                fontSize: 14,
                color: IVORY_SOFT,
                textAlign: "center",
                marginTop: 8,
              }}
            >
              Coming soon with Heathland Links Premium
            </Text>
          </View>

          <View
            style={{ height: 1, backgroundColor: GOLD_LINE, marginVertical: 24 }}
          />

          {FEATURES.map(({ Icon, title, text }) => (
            <View
              key={title}
              style={{ flexDirection: "row", gap: 14, marginBottom: 18 }}
            >
              <View
                style={{
                  width: 38,
                  height: 38,
                  borderRadius: 19,
                  backgroundColor: "rgba(245, 241, 235, 0.08)",
                  justifyContent: "center",
                  alignItems: "center",
                }}
              >
                <Icon color={Colors.gold} size={17} strokeWidth={1.8} />
              </View>
              <View style={{ flex: 1 }}>
                <Text
                  style={{
                    fontSize: 14,
                    fontWeight: "700",
                    color: Colors.ivory,
                  }}
                >
                  {title}
                </Text>
                <Text
                  style={{
                    fontSize: 12,
                    color: IVORY_SOFT,
                    lineHeight: 18,
                    marginTop: 2,
                  }}
                >
                  {text}
                </Text>
              </View>
            </View>
          ))}
        </View>

        <View style={{ flex: 1, minHeight: 24 }} />

        <Text
          style={{
            fontSize: 12,
            color: IVORY_SOFT,
            textAlign: "center",
            marginBottom: 14,
          }}
        >
          You can still join communities, post and chat.
        </Text>
        <TouchableOpacity
          onPress={close}
          style={{
            backgroundColor: Colors.gold,
            borderRadius: Radius.pill,
            paddingVertical: 15,
            alignItems: "center",
            ...Shadow.float,
          }}
        >
          <Text
            style={{
              fontSize: 12,
              fontWeight: "800",
              letterSpacing: 1.5,
              color: Colors.green,
            }}
          >
            BACK TO COMMUNITIES
          </Text>
        </TouchableOpacity>
      </ScrollView>
    </View>
  );
}
