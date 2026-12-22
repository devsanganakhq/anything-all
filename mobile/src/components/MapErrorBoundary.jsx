/**
 * Keeps a map failure inside the map (#3). A render error in a marker or the
 * map view used to unmount the whole app; now the map area shows a retry
 * card and the error is reported.
 */
import React from "react";
import { Text, TouchableOpacity, View } from "react-native";
import { Colors, Radius } from "@/constants/theme";
import { captureException } from "@/utils/posthog";

export class MapErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { error: null, attempt: 0 };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    try {
      captureException?.(error, { area: "map", componentStack: info?.componentStack });
    } catch {}
  }

  retry = () => this.setState((s) => ({ error: null, attempt: s.attempt + 1 }));

  render() {
    if (!this.state.error)
      return (
        <React.Fragment key={this.state.attempt}>{this.props.children}</React.Fragment>
      );
    return (
      <View
        style={{
          flex: 1,
          alignItems: "center",
          justifyContent: "center",
          padding: 32,
          backgroundColor: Colors.ivory,
        }}
      >
        <Text style={{ fontSize: 16, fontWeight: "700", color: Colors.textPrimary }}>
          The map could not be shown
        </Text>
        <Text
          style={{
            fontSize: 13,
            color: Colors.textSecondary,
            textAlign: "center",
            marginTop: 6,
          }}
        >
          Your courses are safe. Try opening the map again.
        </Text>
        <TouchableOpacity
          accessibilityRole="button"
          onPress={this.retry}
          style={{
            marginTop: 18,
            paddingHorizontal: 22,
            paddingVertical: 12,
            borderRadius: Radius.pill,
            backgroundColor: Colors.green,
          }}
        >
          <Text style={{ color: Colors.ivory, fontWeight: "700" }}>Try again</Text>
        </TouchableOpacity>
      </View>
    );
  }
}
