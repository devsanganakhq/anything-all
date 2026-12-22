/**
 * ClaimClubModal — in-app club claim submission.
 * Posts to /api/club-claims, which lands in the Admin Panel's
 * Club Claims queue (admin-panel/src/pages/ClaimsPage.jsx).
 */

import React, { useCallback, useMemo, useState } from "react";
import {
  View,
  Text,
  Modal,
  Pressable,
  ScrollView,
  TouchableOpacity,
  TextInput,
  Dimensions,
  ActivityIndicator,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { X, CheckCircle } from "lucide-react-native";
import { Colors, Radius, Spacing } from "@/constants/theme";
import { courseDisplayName } from "@/utils/courseDisplayName";
import { capture, captureException } from "@/utils/posthog";
import { AnalyticsEvents } from "@/utils/analyticsEvents";

export const CLAIM_ENQUIRY_EMAIL = "Cameron@heathlandlinks.com";

const SHEET_MAX_H = Math.round(Dimensions.get("window").height * 0.9);

const BENEFITS = [
  "Keep course details, facilities and contact information accurate",
  "Add professional imagery, course descriptions and club updates",
  "Promote visitor golf, membership opportunities, events and special offers",
  "Engage with golfers who have played — or want to play — your course",
  "Increase visibility across our maps and discovery features",
  "Display a verified club profile to build trust with potential visitors",
];

function FieldLabel({ children, required }) {
  return (
    <Text
      style={{
        fontSize: 11,
        fontWeight: "700",
        letterSpacing: 0.5,
        color: Colors.textSecondary,
        marginBottom: 6,
        marginTop: 12,
      }}
    >
      {children}
      {required ? <Text style={{ color: Colors.error }}> *</Text> : null}
    </Text>
  );
}

const inputStyle = {
  borderWidth: 1,
  borderColor: Colors.border,
  borderRadius: Radius.sm,
  paddingHorizontal: 12,
  paddingVertical: 10,
  fontSize: 14,
  color: Colors.textPrimary,
  backgroundColor: Colors.white,
};

export function ClaimClubModal({ visible, onClose, course }) {
  const insets = useSafeAreaInsets();
  const { title: clubName } = useMemo(
    () => courseDisplayName(course),
    [course],
  );

  const [form, setForm] = useState({
    contactName: "",
    contactRole: "",
    contactEmail: "",
    contactPhone: "",
    preferredContactMethod: "email",
    authorisedRepresentative: false,
    notes: "",
  });
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState(null);

  const setField = useCallback(
    (key, value) => setForm((prev) => ({ ...prev, [key]: value })),
    [],
  );

  const resetAndClose = useCallback(() => {
    setForm({
      contactName: "",
      contactRole: "",
      contactEmail: "",
      contactPhone: "",
      preferredContactMethod: "email",
      authorisedRepresentative: false,
      notes: "",
    });
    setSubmitted(false);
    setError(null);
    setSubmitting(false);
    onClose?.();
  }, [onClose]);

  const handleSubmit = useCallback(async () => {
    const trimmedName = form.contactName.trim();
    const trimmedEmail = form.contactEmail.trim();
    if (!trimmedName || !trimmedEmail) {
      setError("Please add your name and email address so we can reach you.");
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setError("That email address doesn't look right.");
      return;
    }
    if (!course?.id) {
      setError("Missing course information. Please close and try again.");
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      capture(AnalyticsEvents.CLAIM_CLUB_ENQUIRE_CLICKED, {
        course_id: course.id,
        course_name: clubName,
      });
      const r = await fetch("/api/club-claims", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          courseId: course.id,
          contactName: trimmedName,
          contactRole: form.contactRole.trim() || null,
          contactEmail: trimmedEmail,
          contactPhone: form.contactPhone.trim() || null,
          preferredContactMethod: form.preferredContactMethod,
          authorisedRepresentative: form.authorisedRepresentative,
          notes: form.notes.trim() || null,
        }),
      });
      if (!r.ok) {
        const data = await r.json().catch(() => ({}));
        if (r.status === 409) {
          setSubmitted(true); // treat "already open" as success for the user
          return;
        }
        throw new Error(data?.error || "server_error");
      }
      setSubmitted(true);
    } catch (err) {
      captureException(err, {
        course_id: course?.id,
        context: "claim_club_submit",
      });
      setError(
        "We couldn't submit your claim just now. Please try again in a moment.",
      );
    } finally {
      setSubmitting(false);
    }
  }, [course, clubName, form]);

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={resetAndClose}
    >
      <View
        style={{
          flex: 1,
          backgroundColor: "rgba(0,0,0,0.4)",
          justifyContent: "flex-end",
        }}
      >
        <Pressable
          style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }}
          onPress={resetAndClose}
          accessibilityLabel="Dismiss"
        />
        <View
          style={{
            backgroundColor: Colors.white,
            borderTopLeftRadius: Radius.xl,
            borderTopRightRadius: Radius.xl,
            // Explicit height (not just maxHeight) — on Android the inner
            // ScrollView collapsed to zero because its parent had no height
            // or flex to grow against, leaving only the header strip.
            height: SHEET_MAX_H,
            overflow: "hidden",
          }}
        >
          {/* Header */}
          <View
            style={{
              paddingHorizontal: Spacing.lg,
              paddingTop: 18,
              paddingBottom: 14,
              borderBottomWidth: 1,
              borderBottomColor: Colors.border,
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 12,
            }}
          >
            <Text
              style={{
                flex: 1,
                fontSize: 16,
                fontWeight: "700",
                color: Colors.textPrimary,
                lineHeight: 22,
              }}
            >
              Claim and Manage Your Club Profile
            </Text>
            <TouchableOpacity
              onPress={resetAndClose}
              hitSlop={12}
              accessibilityLabel="Close"
            >
              <X size={20} color={Colors.textMuted} strokeWidth={2} />
            </TouchableOpacity>
          </View>

          {submitted ? (
            <ScrollView
              contentContainerStyle={{
                padding: Spacing.lg,
                paddingBottom: Math.max(insets.bottom, 20),
                alignItems: "center",
              }}
            >
              <CheckCircle color={Colors.green} size={48} strokeWidth={1.6} />
              <Text
                style={{
                  fontSize: 18,
                  fontWeight: "700",
                  color: Colors.textPrimary,
                  marginTop: 14,
                  textAlign: "center",
                }}
              >
                Claim submitted
              </Text>
              <Text
                style={{
                  fontSize: 14,
                  color: Colors.textSecondary,
                  lineHeight: 22,
                  marginTop: 10,
                  textAlign: "center",
                }}
              >
                Thanks — the Heathland Links team will verify your claim for
                {" "}
                <Text style={{ fontWeight: "700" }}>{clubName}</Text> and get
                back to you at the email you provided.
              </Text>
              <TouchableOpacity
                onPress={resetAndClose}
                style={{
                  marginTop: 24,
                  backgroundColor: Colors.green,
                  borderRadius: Radius.md,
                  paddingVertical: 14,
                  paddingHorizontal: 32,
                }}
              >
                <Text
                  style={{
                    fontSize: 12,
                    fontWeight: "700",
                    letterSpacing: 1,
                    color: Colors.ivory,
                  }}
                >
                  DONE
                </Text>
              </TouchableOpacity>
            </ScrollView>
          ) : (
            <ScrollView
              style={{ flex: 1 }}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={{
                padding: Spacing.lg,
                paddingBottom: Math.max(insets.bottom, 20),
              }}
            >
              <Text
                style={{
                  fontSize: 13,
                  color: Colors.textSecondary,
                  lineHeight: 20,
                  marginBottom: 14,
                }}
              >
                Take control of how{" "}
                <Text
                  style={{ fontWeight: "700", color: Colors.textPrimary }}
                >
                  {clubName}
                </Text>{" "}
                is presented to the Heathland Links community.
              </Text>

              {BENEFITS.map((item) => (
                <View
                  key={item}
                  style={{
                    flexDirection: "row",
                    alignItems: "flex-start",
                    gap: 8,
                    marginBottom: 6,
                  }}
                >
                  <Text style={{ color: Colors.green, fontSize: 13 }}>•</Text>
                  <Text
                    style={{
                      flex: 1,
                      fontSize: 12,
                      color: Colors.textSecondary,
                      lineHeight: 18,
                    }}
                  >
                    {item}
                  </Text>
                </View>
              ))}

              <View
                style={{
                  height: 1,
                  backgroundColor: Colors.border,
                  marginVertical: 18,
                }}
              />

              <FieldLabel required>Your full name</FieldLabel>
              <TextInput
                style={inputStyle}
                value={form.contactName}
                onChangeText={(v) => setField("contactName", v)}
                autoCapitalize="words"
                autoComplete="name"
                editable={!submitting}
              />

              <FieldLabel>Position at the club</FieldLabel>
              <TextInput
                style={inputStyle}
                value={form.contactRole}
                onChangeText={(v) => setField("contactRole", v)}
                autoCapitalize="words"
                placeholder="e.g. General Manager"
                placeholderTextColor={Colors.textMuted}
                editable={!submitting}
              />

              <FieldLabel required>Email address</FieldLabel>
              <TextInput
                style={inputStyle}
                value={form.contactEmail}
                onChangeText={(v) => setField("contactEmail", v)}
                keyboardType="email-address"
                autoCapitalize="none"
                autoComplete="email"
                editable={!submitting}
              />

              <FieldLabel>Telephone number</FieldLabel>
              <TextInput
                style={inputStyle}
                value={form.contactPhone}
                onChangeText={(v) => setField("contactPhone", v)}
                keyboardType="phone-pad"
                autoComplete="tel"
                editable={!submitting}
              />

              <FieldLabel>Preferred contact method</FieldLabel>
              <View style={{ flexDirection: "row", gap: 10 }}>
                {[
                  ["email", "Email"],
                  ["phone", "Phone"],
                ].map(([value, label]) => {
                  const active = form.preferredContactMethod === value;
                  return (
                    <TouchableOpacity
                      key={value}
                      onPress={() => setField("preferredContactMethod", value)}
                      style={{
                        flex: 1,
                        borderWidth: 1,
                        borderColor: active ? Colors.green : Colors.border,
                        borderRadius: Radius.sm,
                        paddingVertical: 10,
                        alignItems: "center",
                        backgroundColor: active
                          ? Colors.greenLight
                          : Colors.white,
                      }}
                      disabled={submitting}
                    >
                      <Text
                        style={{
                          fontSize: 13,
                          fontWeight: active ? "700" : "500",
                          color: active ? Colors.green : Colors.textSecondary,
                        }}
                      >
                        {label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>

              <TouchableOpacity
                onPress={() =>
                  setField(
                    "authorisedRepresentative",
                    !form.authorisedRepresentative,
                  )
                }
                style={{
                  flexDirection: "row",
                  alignItems: "flex-start",
                  gap: 10,
                  marginTop: 14,
                }}
                disabled={submitting}
              >
                <View
                  style={{
                    width: 20,
                    height: 20,
                    borderRadius: 4,
                    borderWidth: 1.5,
                    borderColor: form.authorisedRepresentative
                      ? Colors.green
                      : Colors.border,
                    backgroundColor: form.authorisedRepresentative
                      ? Colors.green
                      : Colors.white,
                    justifyContent: "center",
                    alignItems: "center",
                    marginTop: 1,
                  }}
                >
                  {form.authorisedRepresentative ? (
                    <CheckCircle color="#fff" size={12} strokeWidth={3} />
                  ) : null}
                </View>
                <Text
                  style={{
                    flex: 1,
                    fontSize: 13,
                    color: Colors.textSecondary,
                    lineHeight: 18,
                  }}
                >
                  I am authorised to act on behalf of {clubName}.
                </Text>
              </TouchableOpacity>

              <FieldLabel>Additional notes</FieldLabel>
              <TextInput
                style={[inputStyle, { minHeight: 90, textAlignVertical: "top" }]}
                value={form.notes}
                onChangeText={(v) => setField("notes", v)}
                multiline
                placeholder="Anything else we should know?"
                placeholderTextColor={Colors.textMuted}
                editable={!submitting}
              />

              {error ? (
                <Text
                  style={{
                    color: Colors.error,
                    fontSize: 13,
                    marginTop: 14,
                  }}
                >
                  {error}
                </Text>
              ) : null}

              <TouchableOpacity
                onPress={handleSubmit}
                disabled={submitting}
                activeOpacity={0.85}
                style={{
                  backgroundColor: submitting ? Colors.textMuted : Colors.green,
                  borderRadius: Radius.md,
                  paddingVertical: 15,
                  alignItems: "center",
                  marginTop: 22,
                }}
              >
                {submitting ? (
                  <ActivityIndicator color={Colors.ivory} />
                ) : (
                  <Text
                    style={{
                      fontSize: 12,
                      fontWeight: "700",
                      letterSpacing: 1,
                      color: Colors.ivory,
                    }}
                  >
                    SUBMIT CLAIM
                  </Text>
                )}
              </TouchableOpacity>

              <Text
                style={{
                  fontSize: 11,
                  color: Colors.textMuted,
                  textAlign: "center",
                  marginTop: 12,
                }}
              >
                Need to reach us directly? {CLAIM_ENQUIRY_EMAIL}
              </Text>
            </ScrollView>
          )}
        </View>
      </View>
    </Modal>
  );
}
