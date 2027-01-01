import React, { useState } from "react";
import { View, Text, TouchableOpacity, ActivityIndicator, Alert } from "react-native";
import { Mail } from "lucide-react-native";
import { useQueryClient } from "@tanstack/react-query";
import { Colors, Radius } from "@/constants/theme";

/**
 * Compact, non-blocking banner shown to signed-in users whose email address
 * is not yet verified (Addition D). Users can still use the full app.
 */
export function EmailVerificationBanner({ email }) {
  const queryClient = useQueryClient();
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);

  const handleResend = async () => {
    if (sending) return;
    setSending(true);
    try {
      const res = await fetch("/api/auth/resend-verification", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.error || "Could not send verification email.");
      }
      if (data?.alreadyVerified) {
        queryClient.invalidateQueries({ queryKey: ["user-profile"] });
        queryClient.invalidateQueries({ queryKey: ["profile"] });
        Alert.alert("Email Already Verified", "Your email address is already verified.");
        return;
      }
      if (!data?.emailSent) {
        throw new Error(data?.error || "Verification email could not be delivered right now.");
      }
      setSent(true);
      Alert.alert(
        "Verification Email Sent",
        email
          ? `We sent a new verification link to ${email}. It expires in 24 hours.`
          : "We sent a new verification link to your email address.",
      );
    } catch (err) {
      Alert.alert(
        "Unable to Send",
        err?.message || "Please try again in a moment.",
      );
    } finally {
      setSending(false);
    }
  };

  return (
    <View
      style={{
        marginHorizontal: 14,
        marginTop: 10,
        marginBottom: 4,
        paddingHorizontal: 14,
        paddingVertical: 10,
        borderRadius: Radius.md,
        backgroundColor: "#FBF7EC",
        borderWidth: 1,
        borderColor: "rgba(201, 168, 76, 0.45)",
        flexDirection: "row",
        alignItems: "center",
        gap: 10,
      }}
    >
      <Mail color="#9B7A26" size={16} strokeWidth={2} />
      <View style={{ flex: 1 }}>
        <Text
          style={{
            fontSize: 12.5,
            fontWeight: "700",
            color: Colors.textPrimary,
          }}
        >
          Verify your email address
        </Text>
        <Text
          style={{
            fontSize: 11.5,
            color: Colors.textSecondary,
            marginTop: 1,
          }}
        >
          {sent
            ? "Verification link sent — check your inbox."
            : "Check your inbox for your verification link."}
        </Text>
      </View>
      <TouchableOpacity
        onPress={handleResend}
        disabled={sending}
        accessibilityRole="button"
        accessibilityLabel="Resend verification email"
        style={{
          backgroundColor: Colors.green,
          paddingHorizontal: 12,
          paddingVertical: 7,
          borderRadius: Radius.pill,
          minWidth: 68,
          alignItems: "center",
        }}
      >
        {sending ? (
          <ActivityIndicator size="small" color={Colors.ivory} />
        ) : (
          <Text
            style={{
              fontSize: 11,
              fontWeight: "700",
              color: Colors.ivory,
              letterSpacing: 0.4,
            }}
          >
            Resend
          </Text>
        )}
      </TouchableOpacity>
    </View>
  );
}
