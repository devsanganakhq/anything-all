/**
 * AppAlertHost — Global Heathland Links branded Action Sheet & Dialog host.
 *
 * Replaces raw native Alert.alert(...) popups everywhere in the app with a
 * consistent Heritage Ivory / Deep Forest / Antique Gold sheet or dialog:
 *   - Action menus (3+ buttons or option lists without a long message) render
 *     as a smooth bottom sheet with contextual icons and unlimited rows
 *     (also fixing Android's native 3-button AlertDialog truncation).
 *   - Confirmations and notices (1–2 buttons) render as a refined centered
 *     Heritage card dialog.
 *
 * Mounted once in src/app/_layout.jsx.
 */
import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Alert,
  Animated,
  BackHandler,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { FullWindowOverlay } from "react-native-screens";
import {
  AlertCircle,
  Ban,
  Camera,
  CheckCircle2,
  ChevronRight,
  EyeOff,
  Flag,
  Image as ImageIcon,
  Info,
  LogOut,
  MoreHorizontal,
  ShieldAlert,
  Trash2,
  UserMinus,
} from "lucide-react-native";
import { Colors, Radius, Shadow } from "@/constants/theme";

const nativeAlert = Alert.alert.bind(Alert);
let activePresenter = null;

/**
 * Imperatively display a branded Heathland Links alert / action sheet.
 * Matches React Native's Alert.alert(title, message, buttons, options) signature.
 */
export function showAppAlert(title, message, buttons, options) {
  if (activePresenter) {
    activePresenter({ title, message, buttons, options });
    return;
  }
  nativeAlert(title, message, buttons, options);
}

function normalizeButtons(buttons) {
  if (!Array.isArray(buttons) || buttons.length === 0) {
    return [{ text: "OK", style: "default" }];
  }
  return buttons
    .filter(Boolean)
    .map((btn) => ({
      text: String(btn.text || "OK"),
      style: btn.style || "default",
      onPress: typeof btn.onPress === "function" ? btn.onPress : undefined,
    }));
}

function isActionSheetAlert(title, message, buttons) {
  const nonCancel = buttons.filter((b) => b.style !== "cancel");
  if (buttons.length >= 3 || nonCancel.length >= 2) return true;
  const lowerTitle = String(title || "").toLowerCase();
  if (
    !message &&
    (lowerTitle.includes("option") ||
      lowerTitle.includes("report") ||
      lowerTitle.includes("photo") ||
      lowerTitle === "post")
  ) {
    return true;
  }
  return false;
}

function pickHeaderVariant(title, message, buttons) {
  const haystack = `${title || ""} ${message || ""}`.toLowerCase();
  const hasDestructive = buttons.some((b) => b.style === "destructive");

  if (
    haystack.includes("reported") ||
    haystack.includes("invite sent") ||
    haystack.includes("saved") ||
    haystack.includes("thank you") ||
    haystack.includes("success")
  ) {
    return {
      Icon: CheckCircle2,
      color: Colors.success,
      bg: "rgba(44, 110, 73, 0.11)",
    };
  }
  if (
    haystack.includes("report") ||
    haystack.includes("spam") ||
    haystack.includes("harassment")
  ) {
    return {
      Icon: ShieldAlert,
      color: Colors.error,
      bg: "rgba(192, 57, 43, 0.10)",
    };
  }
  if (
    hasDestructive ||
    haystack.includes("delete") ||
    haystack.includes("remove") ||
    haystack.includes("block") ||
    haystack.includes("leave")
  ) {
    return {
      Icon: AlertCircle,
      color: Colors.error,
      bg: "rgba(192, 57, 43, 0.10)",
    };
  }
  if (
    haystack.includes("error") ||
    haystack.includes("failed") ||
    haystack.includes("unable") ||
    haystack.includes("couldn") ||
    haystack.includes("could not") ||
    haystack.includes("required")
  ) {
    return {
      Icon: AlertCircle,
      color: Colors.error,
      bg: "rgba(192, 57, 43, 0.10)",
    };
  }
  if (haystack.includes("option") || !message) {
    return {
      Icon: MoreHorizontal,
      color: Colors.green,
      bg: Colors.greenLight,
    };
  }
  return {
    Icon: Info,
    color: Colors.gold,
    bg: Colors.goldLight,
  };
}

function pickRowIcon(label, style) {
  const lower = String(label || "").toLowerCase();
  if (lower.includes("report") || lower.includes("spam") || lower.includes("inappropriate") || lower.includes("harassment") || lower.includes("misinformation")) {
    return Flag;
  }
  if (lower.includes("hide")) return EyeOff;
  if (lower.includes("delete") || lower.includes("clear")) return Trash2;
  if (lower.includes("block")) return Ban;
  if (lower.includes("unfriend") || lower.includes("remove friend")) return UserMinus;
  if (lower.includes("leave") || lower.includes("sign out") || lower.includes("log out")) return LogOut;
  if (lower.includes("camera") || lower.includes("take photo")) return Camera;
  if (lower.includes("library") || lower.includes("gallery") || lower.includes("choose photo")) return ImageIcon;
  if (style === "destructive") return ShieldAlert;
  return null;
}

export function AppAlertHost() {
  const insets = useSafeAreaInsets();
  const [current, setCurrent] = useState(null);
  const queueRef = useRef([]);
  const currentRef = useRef(null);
  const anim = useRef(new Animated.Value(0)).current;

  currentRef.current = current;

  useEffect(() => {
    const present = (payload) => {
      const normalized = {
        id: `${Date.now()}-${Math.random()}`,
        title: payload.title != null ? String(payload.title) : "",
        message: payload.message != null ? String(payload.message) : "",
        buttons: normalizeButtons(payload.buttons),
        options: payload.options || {},
      };
      if (currentRef.current) {
        queueRef.current.push(normalized);
      } else {
        currentRef.current = normalized;
        setCurrent(normalized);
      }
    };

    activePresenter = present;
    try {
      Alert.alert = (title, message, buttons, options) => {
        // Go through activePresenter so a dialog opened from inside a button
        // handler (Post Options -> Report / Delete) is seen by
        // dismissWithAction's interceptor. Calling present() directly made it
        // think nothing replaced the menu, so it closed the new dialog too.
        (activePresenter || present)({ title, message, buttons, options });
      };
    } catch {
      // If Alert.alert is non-writable in an exotic runtime, fail silently.
    }

    return () => {
      if (activePresenter === present) {
        activePresenter = null;
        try {
          Alert.alert = nativeAlert;
        } catch {}
      }
    };
  }, []);

  useEffect(() => {
    if (!current) return;
    anim.setValue(0);
    Animated.spring(anim, {
      toValue: 1,
      useNativeDriver: true,
      damping: 24,
      stiffness: 280,
      mass: 0.85,
    }).start();
  }, [current, anim]);

  const dismissWithAction = (callback) => {
    let replaced = false;
    const prevPresenter = activePresenter;

    // Allow synchronous chained Alert.alert(...) calls inside onPress
    // (e.g. "Post Options" -> "Report Post") to swap in-place without
    // unmounting/remounting the native Modal on Android.
    currentRef.current = null;
    if (typeof callback === "function") {
      const intercept = (payload) => {
        replaced = true;
        prevPresenter?.(payload);
      };
      activePresenter = intercept;
      try {
        callback();
      } catch (err) {
        console.error("[AppAlertHost] button callback error:", err);
      } finally {
        if (activePresenter === intercept) {
          activePresenter = prevPresenter;
        }
      }
    }

    if (!replaced) {
      const nextQueued = queueRef.current.shift() || null;
      currentRef.current = nextQueued;
      setCurrent(nextQueued);
    }
  };

  useEffect(() => {
    if (!current || Platform.OS !== "android") return undefined;
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      if (current.options?.cancelable === false) return true;
      const cancelBtn = current.buttons.find((b) => b.style === "cancel");
      dismissWithAction(cancelBtn?.onPress || current.options?.onDismiss);
      return true;
    });
    return () => sub.remove();
  }, [current]);

  const sheetMode = useMemo(() => {
    if (!current) return false;
    return isActionSheetAlert(current.title, current.message, current.buttons);
  }, [current]);

  if (!current) return null;

  const cancelButton = current.buttons.find((b) => b.style === "cancel");
  const actionButtons = current.buttons.filter((b) => b.style !== "cancel");
  const canBackdropDismiss = current.options?.cancelable !== false;
  const headerMeta = pickHeaderVariant(
    current.title,
    current.message,
    current.buttons,
  );
  const HeaderIcon = headerMeta.Icon;

  const backdropOpacity = anim.interpolate({
    inputRange: [0, 1],
    outputRange: [0, 1],
  });
  const sheetTranslateY = anim.interpolate({
    inputRange: [0, 1],
    outputRange: [42, 0],
  });
  const dialogScale = anim.interpolate({
    inputRange: [0, 1],
    outputRange: [0.94, 1],
  });

  const handleBackdropPress = () => {
    if (!canBackdropDismiss) return;
    dismissWithAction(cancelButton?.onPress || current.options?.onDismiss);
  };

  const content = (
    <View style={styles.root} pointerEvents="box-none">
      <Animated.View
        style={[styles.backdrop, { opacity: backdropOpacity }]}
      >
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={handleBackdropPress}
          accessibilityLabel="Dismiss dialog"
        />
      </Animated.View>

      {sheetMode ? (
        <Animated.View
          style={[
            styles.sheetContainer,
            {
              paddingBottom: Math.max(insets.bottom, 16) + 8,
              transform: [{ translateY: sheetTranslateY }],
              opacity: backdropOpacity,
            },
          ]}
        >
          <View style={styles.handleBar} />

          <View style={styles.sheetHeader}>
            <View
              style={[
                styles.headerIconBadge,
                { backgroundColor: headerMeta.bg },
              ]}
            >
              <HeaderIcon color={headerMeta.color} size={18} strokeWidth={2} />
            </View>
            <View style={{ flex: 1 }}>
              {current.title ? (
                <Text style={styles.sheetTitle}>{current.title}</Text>
              ) : null}
              {current.message ? (
                <Text style={styles.sheetMessage}>{current.message}</Text>
              ) : null}
            </View>
          </View>

          <ScrollView
            style={styles.actionScroll}
            bounces={false}
            showsVerticalScrollIndicator={false}
          >
            <View style={styles.actionGroup}>
              {actionButtons.map((btn, idx) => {
                const isDestructive = btn.style === "destructive";
                const RowIcon = pickRowIcon(btn.text, btn.style);
                const tint = isDestructive ? Colors.error : Colors.green;
                const iconBg = isDestructive
                  ? "rgba(192, 57, 43, 0.09)"
                  : Colors.greenLight;
                return (
                  <React.Fragment key={`${btn.text}-${idx}`}>
                    {idx > 0 ? <View style={styles.rowDivider} /> : null}
                    <TouchableOpacity
                      activeOpacity={0.72}
                      onPress={() => dismissWithAction(btn.onPress)}
                      style={styles.actionRow}
                      accessibilityRole="button"
                      accessibilityLabel={btn.text}
                    >
                      {RowIcon ? (
                        <View
                          style={[
                            styles.rowIconWrap,
                            { backgroundColor: iconBg },
                          ]}
                        >
                          <RowIcon color={tint} size={17} strokeWidth={2} />
                        </View>
                      ) : null}
                      <Text
                        style={[
                          styles.actionRowText,
                          isDestructive && styles.actionRowTextDestructive,
                        ]}
                      >
                        {btn.text}
                      </Text>
                      <ChevronRight
                        color={
                          isDestructive
                            ? "rgba(192, 57, 43, 0.45)"
                            : Colors.textMuted
                        }
                        size={16}
                        strokeWidth={2}
                      />
                    </TouchableOpacity>
                  </React.Fragment>
                );
              })}
            </View>
          </ScrollView>

          {cancelButton ? (
            <TouchableOpacity
              activeOpacity={0.75}
              onPress={() => dismissWithAction(cancelButton.onPress)}
              style={styles.cancelPill}
              accessibilityRole="button"
              accessibilityLabel={cancelButton.text}
            >
              <Text style={styles.cancelPillText}>{cancelButton.text}</Text>
            </TouchableOpacity>
          ) : null}
        </Animated.View>
      ) : (
        <View style={styles.dialogCenter} pointerEvents="box-none">
          <Animated.View
            style={[
              styles.dialogCard,
              {
                opacity: backdropOpacity,
                transform: [{ scale: dialogScale }],
              },
            ]}
          >
            <View
              style={[
                styles.dialogIconBadge,
                { backgroundColor: headerMeta.bg },
              ]}
            >
              <HeaderIcon color={headerMeta.color} size={22} strokeWidth={2} />
            </View>

            {current.title ? (
              <Text style={styles.dialogTitle}>{current.title}</Text>
            ) : null}
            {current.message ? (
              <Text style={styles.dialogMessage}>{current.message}</Text>
            ) : null}

            <View
              style={[
                styles.dialogActions,
                current.buttons.length === 1 && styles.dialogActionsSingle,
              ]}
            >
              {cancelButton ? (
                <TouchableOpacity
                  activeOpacity={0.75}
                  onPress={() => dismissWithAction(cancelButton.onPress)}
                  style={[styles.dialogBtn, styles.dialogBtnSecondary]}
                  accessibilityRole="button"
                  accessibilityLabel={cancelButton.text}
                >
                  <Text style={styles.dialogBtnSecondaryText}>
                    {cancelButton.text}
                  </Text>
                </TouchableOpacity>
              ) : null}

              {(actionButtons.length > 0
                ? actionButtons
                : cancelButton
                  ? []
                  : [{ text: "OK", style: "default" }]
              ).map((btn, idx) => {
                const isDestructive = btn.style === "destructive";
                return (
                  <TouchableOpacity
                    key={`${btn.text}-${idx}`}
                    activeOpacity={0.8}
                    onPress={() => dismissWithAction(btn.onPress)}
                    style={[
                      styles.dialogBtn,
                      isDestructive
                        ? styles.dialogBtnDestructive
                        : styles.dialogBtnPrimary,
                    ]}
                    accessibilityRole="button"
                    accessibilityLabel={btn.text}
                  >
                    <Text style={styles.dialogBtnPrimaryText}>{btn.text}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </Animated.View>
        </View>
      )}
    </View>
  );

  // On iOS, FullWindowOverlay renders above active native <Modal> sheets
  // (e.g. photo viewers) without hitting UIKit's single-modal conflict.
  if (Platform.OS === "ios") {
    return <FullWindowOverlay>{content}</FullWindowOverlay>;
  }

  return (
    <Modal
      visible
      transparent
      statusBarTranslucent
      animationType="none"
      onRequestClose={handleBackdropPress}
    >
      {content}
    </Modal>
  );
}

const styles = StyleSheet.create({
  root: {
    ...StyleSheet.absoluteFillObject,
    justifyContent: "flex-end",
    zIndex: 9999,
  },
  backdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: "rgba(18, 34, 24, 0.56)",
  },

  // ── Bottom Action Sheet ──────────────────────────────────────────────────
  sheetContainer: {
    backgroundColor: Colors.ivory,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderTopWidth: 1,
    borderLeftWidth: 1,
    borderRightWidth: 1,
    borderColor: Colors.border,
    paddingHorizontal: 18,
    paddingTop: 10,
    maxHeight: "78%",
    ...Shadow.float,
  },
  handleBar: {
    width: 38,
    height: 4,
    borderRadius: 2,
    backgroundColor: "#D1C9BC",
    alignSelf: "center",
    marginBottom: 14,
  },
  sheetHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 4,
    marginBottom: 14,
  },
  headerIconBadge: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: "center",
    justifyContent: "center",
  },
  sheetTitle: {
    fontSize: 20,
    fontWeight: "400",
    fontStyle: "italic",
    color: Colors.textPrimary,
    lineHeight: 25,
  },
  sheetMessage: {
    fontSize: 13,
    color: Colors.textSecondary,
    lineHeight: 19,
    marginTop: 2,
  },
  actionScroll: {
    flexGrow: 0,
  },
  actionGroup: {
    backgroundColor: Colors.white,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Colors.border,
    overflow: "hidden",
  },
  actionRow: {
    flexDirection: "row",
    alignItems: "center",
    paddingVertical: 14,
    paddingHorizontal: 14,
    gap: 12,
  },
  rowIconWrap: {
    width: 34,
    height: 34,
    borderRadius: 10,
    alignItems: "center",
    justifyContent: "center",
  },
  actionRowText: {
    flex: 1,
    fontSize: 15,
    fontWeight: "600",
    color: Colors.textPrimary,
  },
  actionRowTextDestructive: {
    color: Colors.error,
  },
  rowDivider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: Colors.divider,
    marginLeft: 14,
  },
  cancelPill: {
    marginTop: 10,
    backgroundColor: Colors.ivoryDeep,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: Radius.md,
    paddingVertical: 14,
    alignItems: "center",
    justifyContent: "center",
  },
  cancelPillText: {
    fontSize: 14,
    fontWeight: "700",
    letterSpacing: 0.4,
    color: Colors.textPrimary,
  },

  // ── Centered Heritage Dialog ─────────────────────────────────────────────
  dialogCenter: {
    ...StyleSheet.absoluteFillObject,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 24,
  },
  dialogCard: {
    width: "100%",
    maxWidth: 344,
    backgroundColor: Colors.ivory,
    borderRadius: Radius.xl,
    borderWidth: 1,
    borderColor: Colors.border,
    paddingHorizontal: 22,
    paddingTop: 24,
    paddingBottom: 20,
    alignItems: "center",
    ...Shadow.float,
  },
  dialogIconBadge: {
    width: 46,
    height: 46,
    borderRadius: 23,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 14,
  },
  dialogTitle: {
    fontSize: 21,
    fontWeight: "400",
    fontStyle: "italic",
    color: Colors.textPrimary,
    textAlign: "center",
    lineHeight: 27,
  },
  dialogMessage: {
    fontSize: 14,
    color: Colors.textSecondary,
    textAlign: "center",
    lineHeight: 21,
    marginTop: 8,
  },
  dialogActions: {
    flexDirection: "row",
    gap: 10,
    marginTop: 20,
    width: "100%",
  },
  dialogActionsSingle: {
    justifyContent: "center",
  },
  dialogBtn: {
    flex: 1,
    paddingVertical: 13,
    paddingHorizontal: 14,
    borderRadius: Radius.md,
    alignItems: "center",
    justifyContent: "center",
  },
  dialogBtnPrimary: {
    backgroundColor: Colors.green,
  },
  dialogBtnDestructive: {
    backgroundColor: Colors.error,
  },
  dialogBtnSecondary: {
    backgroundColor: Colors.ivoryDeep,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  dialogBtnPrimaryText: {
    fontSize: 13,
    fontWeight: "700",
    letterSpacing: 0.5,
    color: Colors.textInverse,
  },
  dialogBtnSecondaryText: {
    fontSize: 13,
    fontWeight: "700",
    letterSpacing: 0.4,
    color: Colors.textPrimary,
  },
});
