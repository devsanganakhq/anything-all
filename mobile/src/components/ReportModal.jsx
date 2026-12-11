/**
 * ReportModal — shared sheet for the three in-app report flows:
 *   - missing_course  (Explore search)
 *   - missing_club    (Club Memberships search)
 *   - app_issue       (Profile → Support & Help)
 *
 * Posts to /api/reports; rows land in the Admin Panel's Reports Inbox.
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
  Platform,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Constants from "expo-constants";
import { X, CheckCircle } from "lucide-react-native";
import { Colors, Radius, Spacing } from "@/constants/theme";

const SHEET_MAX_H = Math.round(Dimensions.get("window").height * 0.9);

const TITLES = {
  missing_course: "Report a missing course",
  missing_club: "Report a missing club",
  app_issue: "Report an issue",
};

const SUBTITLES = {
  missing_course:
    "Can't find the course you're looking for? Tell us about it and we'll add it.",
  missing_club:
    "Not finding your club? Share a few details and we'll track it down.",
  app_issue:
    "Something's not working as expected? Let us know what happened.",
};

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

export function ReportModal({
  visible,
  onClose,
  reportType,
  defaults = {},
}) {
  const insets = useSafeAreaInsets();
  const [form, setForm] = useState({
    clubName: "",
    courseName: "",
    country: "",
    locationText: "",
    appSection: "",
    description: "",
    website: "",
  });
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState(null);

  // Apply caller-supplied defaults the first time the modal becomes visible.
  React.useEffect(() => {
    if (visible) {
      setForm((prev) => ({ ...prev, ...defaults }));
      setSubmitted(false);
      setError(null);
    }
    // defaults is a plain object from the caller; we only want this on open
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const setField = useCallback(
    (key, value) => setForm((prev) => ({ ...prev, [key]: value })),
    [],
  );

  const deviceInfo = useMemo(
    () => ({
      platform: Platform.OS,
      os_version: String(Platform.Version ?? ""),
      app_version:
        Constants.expoConfig?.version ||
        Constants.manifest2?.extra?.expoClient?.version ||
        "",
    }),
    [],
  );

  const resetAndClose = useCallback(() => {
    setForm({
      clubName: "",
      courseName: "",
      country: "",
      locationText: "",
      appSection: "",
      description: "",
      website: "",
    });
    setSubmitted(false);
    setError(null);
    setSubmitting(false);
    onClose?.();
  }, [onClose]);

  const handleSubmit = useCallback(async () => {
    setError(null);
    if (reportType === "missing_course") {
      if (!form.clubName.trim() || !form.courseName.trim()) {
        setError("Please add both the club name and the course name.");
        return;
      }
    } else if (reportType === "missing_club") {
      if (!form.clubName.trim()) {
        setError("Please add the club's name.");
        return;
      }
    } else if (reportType === "app_issue") {
      if (!form.description.trim()) {
        setError("Please describe what happened.");
        return;
      }
    }

    setSubmitting(true);
    try {
      const r = await fetch("/api/reports", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          reportType,
          clubName: form.clubName.trim() || null,
          courseName: form.courseName.trim() || null,
          country: form.country.trim() || null,
          locationText: form.locationText.trim() || null,
          appSection: form.appSection.trim() || null,
          description: form.description.trim() || null,
          website: form.website.trim() || null,
          deviceInfo,
        }),
      });
      if (!r.ok) {
        const data = await r.json().catch(() => ({}));
        throw new Error(data?.error || "server_error");
      }
      setSubmitted(true);
    } catch (err) {
      setError(
        "We couldn't send that just now. Please try again in a moment.",
      );
    } finally {
      setSubmitting(false);
    }
  }, [form, reportType, deviceInfo]);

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
            // or flex to grow against, leaving only the header strip (#7).
            height: SHEET_MAX_H,
            overflow: "hidden",
          }}
        >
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
              {TITLES[reportType] || "Report"}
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
                Thanks — we've got it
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
                We'll take a look as soon as possible. You'll see a
                notification in Heathland Links when it's resolved.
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
                  marginBottom: 6,
                }}
              >
                {SUBTITLES[reportType] || ""}
              </Text>

              {reportType === "missing_course" ? (
                <>
                  <FieldLabel required>Club name</FieldLabel>
                  <TextInput
                    style={inputStyle}
                    value={form.clubName}
                    onChangeText={(v) => setField("clubName", v)}
                    autoCapitalize="words"
                    editable={!submitting}
                  />
                  <FieldLabel required>Course name</FieldLabel>
                  <TextInput
                    style={inputStyle}
                    value={form.courseName}
                    onChangeText={(v) => setField("courseName", v)}
                    autoCapitalize="words"
                    editable={!submitting}
                  />
                  <FieldLabel>Country</FieldLabel>
                  <TextInput
                    style={inputStyle}
                    value={form.country}
                    onChangeText={(v) => setField("country", v)}
                    autoCapitalize="words"
                    editable={!submitting}
                  />
                  <FieldLabel>Town / city / region (optional)</FieldLabel>
                  <TextInput
                    style={inputStyle}
                    value={form.locationText}
                    onChangeText={(v) => setField("locationText", v)}
                    autoCapitalize="words"
                    editable={!submitting}
                  />
                  <FieldLabel>Website (optional)</FieldLabel>
                  <TextInput
                    style={inputStyle}
                    value={form.website}
                    onChangeText={(v) => setField("website", v)}
                    autoCapitalize="none"
                    keyboardType="url"
                    editable={!submitting}
                  />
                </>
              ) : reportType === "missing_club" ? (
                <>
                  <FieldLabel required>Club name</FieldLabel>
                  <TextInput
                    style={inputStyle}
                    value={form.clubName}
                    onChangeText={(v) => setField("clubName", v)}
                    autoCapitalize="words"
                    editable={!submitting}
                  />
                  <FieldLabel>Country</FieldLabel>
                  <TextInput
                    style={inputStyle}
                    value={form.country}
                    onChangeText={(v) => setField("country", v)}
                    autoCapitalize="words"
                    editable={!submitting}
                  />
                  <FieldLabel>Notes (optional)</FieldLabel>
                  <TextInput
                    style={[inputStyle, { minHeight: 100, textAlignVertical: "top" }]}
                    value={form.description}
                    onChangeText={(v) => setField("description", v)}
                    multiline
                    editable={!submitting}
                  />
                </>
              ) : (
                <>
                  <FieldLabel>App section (optional)</FieldLabel>
                  <TextInput
                    style={inputStyle}
                    value={form.appSection}
                    onChangeText={(v) => setField("appSection", v)}
                    placeholder="e.g. Explore map, Passport tab"
                    placeholderTextColor={Colors.textMuted}
                    autoCapitalize="words"
                    editable={!submitting}
                  />
                  <FieldLabel required>Describe the issue</FieldLabel>
                  <TextInput
                    style={[inputStyle, { minHeight: 140, textAlignVertical: "top" }]}
                    value={form.description}
                    onChangeText={(v) => setField("description", v)}
                    multiline
                    placeholder="What were you doing when it happened?"
                    placeholderTextColor={Colors.textMuted}
                    editable={!submitting}
                  />
                </>
              )}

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
                    {reportType === "app_issue" ? "REPORT" : "SUBMIT"}
                  </Text>
                )}
              </TouchableOpacity>
            </ScrollView>
          )}
        </View>
      </View>
    </Modal>
  );
}
