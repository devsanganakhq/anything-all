import React from "react";
import { StatusBar } from "expo-status-bar";
import { useIsFocused } from "@react-navigation/native";

/**
 * Status bar colour for one screen. Screens stay mounted underneath the next
 * one, so the setting only applies while this screen is the one on show;
 * otherwise the app default (dark icons) takes over.
 */
export function ScreenStatusBar({ style }) {
  return useIsFocused() ? <StatusBar style={style} /> : null;
}
