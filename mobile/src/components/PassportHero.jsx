/**
 * The passport "booklet" card, shared by your own passport and other golfers'
 * profiles so the two always look the same.
 */
import React from "react";
import { View, Text } from "react-native";
import { Colors, Spacing, Radius, Shadow, TIGHT_FONT_SCALE } from "@/constants/theme";
import { HomeClubIcon } from "@/components/ClubIcons";
import { SHOW_RANKINGS } from "@/constants/courseConstants";

function passportLevel(playedCount) {
  return Math.max(1, Math.floor(Number(playedCount || 0) / 5) + 1);
}

function memberSinceLabel(profile) {
  if (profile?.member_since) {
    const raw = String(profile.member_since);
    const year = raw.match(/\d{4}/)?.[0] || raw;
    return `MEMBER SINCE ${year}`;
  }
  if (profile?.created_at) {
    return `MEMBER SINCE ${new Date(profile.created_at).getFullYear()}`;
  }
  return null;
}

function listsLabel(completed, total) {
  return total ? `${completed || 0}/${total}` : completed || 0;
}

/**
 * `avatar` is passed in because what a tap does differs: edit your own photo,
 * or view someone else's full screen. A value of null or undefined shows "–",
 * for golfers whose activity is hidden.
 */
export function PassportHero({
  avatar,
  name,
  homeClubName,
  profile,
  played,
  rounds,
  reviews,
  top100,
  countries,
  listsCompleted,
  listsTotal,
  badges,
}) {
  const sinceLabel = memberSinceLabel(profile);
  const shown = (value) => value ?? "–";

  return (
    <View
      style={{
        marginHorizontal: Spacing.screenH,
        backgroundColor: Colors.green,
        borderRadius: 24,
        padding: 10,
        marginBottom: 14,
        ...Shadow.float,
      }}
    >
      <View
        style={{
          borderRadius: 17,
          borderWidth: 1,
          borderColor: "rgba(201, 168, 76, 0.38)",
          paddingHorizontal: 16,
          paddingTop: 16,
          paddingBottom: 14,
          overflow: "hidden",
          position: "relative",
        }}
      >
        {/* Subtle embossed HL crest watermark */}
        <Text
          pointerEvents="none"
          style={{
            position: "absolute",
            right: 12,
            top: -2,
            fontSize: 54,
            fontWeight: "700",
            fontStyle: "italic",
            color: "rgba(201, 168, 76, 0.08)",
            letterSpacing: -2,
          }}
        >
          HL
        </Text>

        {/* Member identity row */}
        <View style={{ flexDirection: "row", alignItems: "center", gap: 14 }}>
          {avatar}

          <View style={{ flex: 1, minWidth: 0 }}>
            <Text
              numberOfLines={1}
              adjustsFontSizeToFit
              style={{
                fontSize: 23,
                fontWeight: "300",
                fontStyle: "italic",
                color: Colors.ivory,
                lineHeight: 27,
              }}
            >
              {name}
            </Text>

            {homeClubName ? (
              <View
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 5,
                  marginTop: 3,
                }}
              >
                <HomeClubIcon size={11} color="rgba(229, 198, 117, 0.85)" />
                <Text
                  numberOfLines={1}
                  style={{
                    fontSize: 12,
                    color: "rgba(245, 241, 235, 0.78)",
                    flex: 1,
                  }}
                >
                  {homeClubName}
                </Text>
              </View>
            ) : null}

            <View
              style={{
                flexDirection: "row",
                flexWrap: "wrap",
                gap: 6,
                marginTop: 8,
              }}
            >
              {played != null && (
                <View
                  style={{
                    backgroundColor: Colors.gold,
                    paddingHorizontal: 10,
                    paddingVertical: 3.5,
                    borderRadius: Radius.pill,
                  }}
                >
                  <Text
                    style={{
                      fontSize: 9,
                      fontWeight: "800",
                      letterSpacing: 1.4,
                      color: "#162E20",
                    }}
                  >
                    {`LEVEL ${passportLevel(played)}`}
                  </Text>
                </View>
              )}
              {sinceLabel && (
                <View
                  style={{
                    paddingHorizontal: 10,
                    paddingVertical: 3.5,
                    borderRadius: Radius.pill,
                    borderWidth: 1,
                    borderColor: "rgba(201, 168, 76, 0.45)",
                  }}
                >
                  <Text
                    style={{
                      fontSize: 8.5,
                      fontWeight: "700",
                      letterSpacing: 1,
                      color: "rgba(245, 241, 235, 0.86)",
                    }}
                  >
                    {sinceLabel}
                  </Text>
                </View>
              )}
            </View>
          </View>
        </View>

        {/* Fine gold hairline divider */}
        <View
          style={{
            height: 1,
            backgroundColor: "rgba(201, 168, 76, 0.28)",
            marginVertical: 16,
          }}
        />

        {/* Primary 3-column ledger */}
        <View style={{ flexDirection: "row", marginBottom: 14 }}>
          <HeroStat label="COURSES PLAYED" value={shown(played)} />
          <View style={{ width: 1, backgroundColor: "rgba(201, 168, 76, 0.22)" }} />
          <HeroStat label="ROUNDS" value={shown(rounds)} />
          <View style={{ width: 1, backgroundColor: "rgba(201, 168, 76, 0.22)" }} />
          <HeroStat
            label={SHOW_RANKINGS ? "TOP 100 B&I" : "REVIEWS"}
            value={shown(SHOW_RANKINGS ? top100 : reviews)}
            gold
          />
        </View>

        {/* Secondary Passport Strip */}
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-around",
            backgroundColor: "rgba(245, 241, 235, 0.08)",
            borderRadius: 12,
            paddingVertical: 9,
            paddingHorizontal: 8,
          }}
        >
          <StripItem value={shown(countries)} label={countries === 1 ? "Country" : "Countries"} />
          <Text style={{ color: "rgba(201, 168, 76, 0.45)" }}>·</Text>
          <StripItem
            value={listsCompleted == null ? "–" : listsLabel(listsCompleted, listsTotal)}
            label="Lists"
          />
          <Text style={{ color: "rgba(201, 168, 76, 0.45)" }}>·</Text>
          <StripItem value={shown(badges)} label="Badges" />
        </View>
      </View>
    </View>
  );
}

function StripItem({ value, label }) {
  return (
    <Text
      style={{
        fontSize: 11,
        fontWeight: "600",
        color: "rgba(245, 241, 235, 0.86)",
      }}
    >
      <Text style={{ fontWeight: "800", color: Colors.gold }}>{value}</Text>{" "}
      {label}
    </Text>
  );
}

function HeroStat({ label, value, gold }) {
  return (
    <View style={{ flex: 1, alignItems: "center" }}>
      <Text
        style={{
          fontSize: 26,
          fontWeight: "700",
          color: gold ? Colors.gold : Colors.ivory,
          letterSpacing: -0.5,
        }}
      >
        {value}
      </Text>
      <Text
        // Capped so a long word is never split across lines.
        maxFontSizeMultiplier={TIGHT_FONT_SCALE}
        style={{
          fontSize: 7,
          fontWeight: "700",
          letterSpacing: 0.8,
          color: "rgba(245,241,235,0.5)",
          marginTop: 3,
          textAlign: "center",
          lineHeight: 10,
        }}
      >
        {label}
      </Text>
    </View>
  );
}
