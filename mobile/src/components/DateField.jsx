import React, { useState } from "react";
import { View, Text, TouchableOpacity, Modal, Pressable } from "react-native";
import { Calendar } from "react-native-calendars";
import { Calendar as CalendarIcon, ChevronLeft, ChevronRight } from "lucide-react-native";
import { Colors, Spacing, Radius } from "@/constants/theme";
import { toCalendarDate, todayDateString } from "@/utils/calendarDate";

function label(value) {
  const date = toCalendarDate(value);
  return Number.isNaN(date.getTime())
    ? "Choose a date"
    : date.toLocaleDateString("en-GB", {
        day: "numeric",
        month: "long",
        year: "numeric",
      });
}

/**
 * Date picker for a calendar day. `value` and `onChange` use YYYY-MM-DD, the
 * only format the server accepts, so a date can never be mistyped. Days after
 * today on this phone cannot be chosen.
 */
export function DateField({ value, onChange }) {
  const today = todayDateString();
  const [open, setOpen] = useState(false);
  const [month, setMonth] = useState(value || today);

  const show = () => {
    setMonth(value || today);
    setOpen(true);
  };

  // Rounds can be years old; stepping month by month would be too slow.
  const stepYear = (by) => {
    const [year, mm] = month.split("-");
    const next = `${Number(year) + by}-${mm}-01`;
    setMonth(next > today ? today : next);
  };

  return (
    <>
      <TouchableOpacity
        accessibilityRole="button"
        accessibilityLabel={`Date played: ${label(value)}`}
        onPress={show}
        style={{
          flexDirection: "row",
          justifyContent: "space-between",
          alignItems: "center",
          borderBottomWidth: 1,
          borderBottomColor: Colors.border,
          paddingVertical: 12,
          marginBottom: 28,
        }}
      >
        <Text style={{ fontSize: 15, color: Colors.textPrimary }}>
          {label(value)}
        </Text>
        <CalendarIcon color={Colors.textSecondary} size={18} strokeWidth={1.8} />
      </TouchableOpacity>

      <Modal
        visible={open}
        transparent
        animationType="fade"
        onRequestClose={() => setOpen(false)}
      >
        <View
          style={{
            flex: 1,
            justifyContent: "center",
            padding: Spacing.screenH,
            backgroundColor: "rgba(0,0,0,0.4)",
          }}
        >
          <Pressable
            accessibilityLabel="Close calendar"
            onPress={() => setOpen(false)}
            style={{ position: "absolute", top: 0, left: 0, right: 0, bottom: 0 }}
          />
          <View
            style={{
              backgroundColor: Colors.white,
              borderRadius: Radius.md,
              padding: 12,
            }}
          >
            <View
              style={{
                flexDirection: "row",
                justifyContent: "center",
                alignItems: "center",
                gap: 20,
                paddingBottom: 4,
              }}
            >
              <TouchableOpacity
                accessibilityLabel="Previous year"
                onPress={() => stepYear(-1)}
                hitSlop={12}
              >
                <ChevronLeft color={Colors.green} size={20} />
              </TouchableOpacity>
              <Text
                style={{ fontSize: 14, fontWeight: "700", color: Colors.textPrimary }}
              >
                {month.slice(0, 4)}
              </Text>
              <TouchableOpacity
                accessibilityLabel="Next year"
                onPress={() => stepYear(1)}
                disabled={month.slice(0, 4) >= today.slice(0, 4)}
                hitSlop={12}
                style={{ opacity: month.slice(0, 4) >= today.slice(0, 4) ? 0.3 : 1 }}
              >
                <ChevronRight color={Colors.green} size={20} />
              </TouchableOpacity>
            </View>
            <Calendar
              initialDate={month}
              maxDate={today}
              firstDay={1}
              enableSwipeMonths
              onMonthChange={(m) => setMonth(m.dateString)}
              markedDates={value ? { [value]: { selected: true } } : {}}
              onDayPress={(day) => {
                onChange(day.dateString);
                setOpen(false);
              }}
              theme={{
                selectedDayBackgroundColor: Colors.green,
                todayTextColor: Colors.green,
                arrowColor: Colors.green,
              }}
            />
          </View>
        </View>
      </Modal>
    </>
  );
}
