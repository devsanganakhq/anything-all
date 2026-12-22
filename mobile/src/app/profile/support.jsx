/**
 * Support & Help — dedicated screen (was an Alert.alert popup).
 * Keeps the email-support link AND adds a Report an issue form that
 * writes to user_reports → Admin Panel Reports Inbox.
 */
import React, { useState } from "react";
import {
  View,
  Text,
  ScrollView,
  TouchableOpacity,
  Linking,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  ChevronLeft,
  Mail,
  HelpCircle,
  AlertTriangle,
} from "lucide-react-native";
import { useRouter } from "expo-router";
import { Colors, Spacing, Radius, Shadow } from "@/constants/theme";
import { ReportModal } from "@/components/ReportModal";

const SUPPORT_EMAIL = "Cameron@heathlandlinks.com";

function SupportRow({ icon: Icon, title, subtitle, onPress, destructive }) {
  return (
    <TouchableOpacity
      accessibilityRole="button"
      onPress={onPress}
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 14,
        padding: 16,
        backgroundColor: Colors.white,
        borderRadius: Radius.md,
        borderWidth: 1,
        borderColor: Colors.border,
        marginBottom: 12,
        ...Shadow.card,
      }}
    >
      <View
        style={{
          width: 40,
          height: 40,
          borderRadius: 20,
          backgroundColor: destructive ? "#FDE8E6" : Colors.greenLight,
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <Icon
          color={destructive ? Colors.error : Colors.green}
          size={19}
          strokeWidth={1.8}
        />
      </View>
      <View style={{ flex: 1 }}>
        <Text
          style={{ fontSize: 14, fontWeight: "700", color: Colors.textPrimary }}
        >
          {title}
        </Text>
        {subtitle ? (
          <Text
            style={{
              fontSize: 12,
              color: Colors.textSecondary,
              marginTop: 2,
              lineHeight: 17,
            }}
          >
            {subtitle}
          </Text>
        ) : null}
      </View>
    </TouchableOpacity>
  );
}

export default function SupportScreen() {
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const [reportOpen, setReportOpen] = useState(false);

  return (
    <View style={{ flex: 1, backgroundColor: Colors.ivory }}>
      <View
        style={{
          paddingTop: insets.top + 10,
          paddingHorizontal: Spacing.screenH,
          paddingBottom: 14,
          backgroundColor: Colors.white,
          borderBottomWidth: 1,
          borderBottomColor: Colors.border,
          flexDirection: "row",
          alignItems: "center",
          gap: 12,
        }}
      >
        <TouchableOpacity
          onPress={() => router.back()}
          accessibilityRole="button"
          accessibilityLabel="Back"
          style={{
            width: 36,
            height: 36,
            borderRadius: 18,
            backgroundColor: Colors.greenLight,
            justifyContent: "center",
            alignItems: "center",
          }}
        >
          <ChevronLeft color={Colors.green} size={20} strokeWidth={1.8} />
        </TouchableOpacity>
        <Text
          style={{
            fontSize: 18,
            fontStyle: "italic",
            fontWeight: "300",
            color: Colors.textPrimary,
          }}
        >
          Support & Help
        </Text>
      </View>

      <ScrollView
        contentContainerStyle={{
          padding: Spacing.screenH,
          paddingBottom: insets.bottom + 32,
        }}
      >
        <Text
          style={{
            fontSize: 11,
            fontWeight: "700",
            letterSpacing: 1.2,
            color: Colors.textMuted,
            marginBottom: 10,
          }}
        >
          CONTACT US
        </Text>
        <SupportRow
          icon={Mail}
          title="Email support"
          subtitle={SUPPORT_EMAIL}
          onPress={() =>
            Linking.openURL(
              `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(
                "Heathland Links — Support request",
              )}`,
            ).catch(() => {})
          }
        />
        <SupportRow
          icon={HelpCircle}
          title="Visit our website"
          subtitle="heathlandlinks.com"
          onPress={() =>
            Linking.openURL("https://heathlandlinks.com").catch(() => {})
          }
        />

        <Text
          style={{
            fontSize: 11,
            fontWeight: "700",
            letterSpacing: 1.2,
            color: Colors.textMuted,
            marginTop: 18,
            marginBottom: 10,
          }}
        >
          FOUND A BUG?
        </Text>
        <SupportRow
          icon={AlertTriangle}
          title="Report an issue"
          subtitle="Tell us what went wrong — we'll get a notification back to you once it's resolved."
          onPress={() => setReportOpen(true)}
        />
      </ScrollView>

      <ReportModal
        visible={reportOpen}
        onClose={() => setReportOpen(false)}
        reportType="app_issue"
      />
    </View>
  );
}
