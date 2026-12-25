import { router } from "expo-router";
import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { useAuth } from "../auth/AuthProvider";
import { AppChrome } from "../components/AppChrome";
import { LikesPanel } from "../components/LikesPanel";
import { canSeeWhoLiked, planFor } from "../utils/accountAccess";
import { colors, radius, spacing, useThemedStyles } from "../theme";

/**
 * Standalone "Qui m'a liké" route, used for the free-account upsell and deep
 * links. Premium/God Mode reach the same content as a home tab.
 */
export default function LikesScreen() {
  const { user } = useAuth();
  const plan = planFor(user);
  const styles = useThemedStyles(baseStyles);
  // Premium users land on the Likes tab; free users come here from "Moi".
  const active = canSeeWhoLiked(user) ? "likes" : "me";

  return (
    <AppChrome active={active}>
      <View style={styles.page}>
        <View style={styles.header}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Retour"
            hitSlop={8}
            onPress={() => router.back()}
            style={({ pressed }) => [styles.backButton, pressed && styles.pressed]}
          >
            <Text style={styles.backGlyph}>←</Text>
          </Pressable>
          <Text accessibilityRole="header" style={styles.title}>
            Qui m’a liké
          </Text>
          <View
            style={[styles.planPill, { backgroundColor: plan.background, borderColor: plan.background }]}
          >
            <Text style={[styles.planPillText, { color: plan.color }]}>
              {plan.icon ? `${plan.icon} ` : ""}
              {plan.name}
            </Text>
          </View>
        </View>

        <LikesPanel inset />
      </View>
    </AppChrome>
  );
}

const baseStyles = StyleSheet.create({
  page: { flex: 1 },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.sm,
    paddingHorizontal: 20,
    paddingTop: 14,
    paddingBottom: spacing.sm,
  },
  backButton: { width: 36, height: 36, alignItems: "center", justifyContent: "center" },
  backGlyph: { fontSize: 20, color: colors.ink },
  pressed: { opacity: 0.6 },
  title: { flex: 1, fontSize: 20, fontWeight: "800", color: colors.ink, letterSpacing: -0.4 },
  planPill: {
    borderWidth: 1,
    borderRadius: radius.pill,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  planPillText: { fontSize: 11, fontWeight: "700" },
});
