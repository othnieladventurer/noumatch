import React from "react";
import { Linking, Pressable, StyleSheet, Text, View } from "react-native";

import { useAuth } from "../auth/AuthProvider";
import { colors, radius, spacing, useThemedStyles } from "../theme";
import { formatRestrictionDate, supportMailto } from "./AccountRestricted";

/**
 * Banner for a limited account (`restriction`): the user can log in, but
 * discovery actions and new messages are blocked. Shown under the top nav.
 */
export function AccountLimitedBanner() {
  const { accountNotice } = useAuth();
  const styles = useThemedStyles(baseStyles);

  if (accountNotice?.code !== "account_limited") return null;

  const reason = accountNotice.reason?.trim();
  const expires = formatRestrictionDate(accountNotice.expiresAt);

  const contact = () => {
    const subject = `NouMatch — Compte limité${reason ? ` : ${reason}` : ""}`;
    void Linking.openURL(supportMailto(subject.slice(0, 180))).catch(() => undefined);
  };

  return (
    <View style={styles.banner} accessibilityRole="alert">
      <Text style={styles.title}>Votre compte est limité</Text>
      <Text style={styles.copy}>
        Vous pouvez vous connecter, mais vous ne pouvez pas utiliser la découverte ni envoyer de nouveaux messages.
      </Text>
      {reason || expires ? (
        <Text style={styles.meta}>
          {reason ? `Raison : ${reason}` : ""}
          {reason && expires ? " · " : ""}
          {expires ? `Fin : ${expires}` : ""}
        </Text>
      ) : null}
      <Pressable accessibilityRole="link" accessibilityLabel="Contacter le support" onPress={contact} hitSlop={6}>
        <Text style={styles.link}>Contacter le support pour demander un examen</Text>
      </Pressable>
    </View>
  );
}

const baseStyles = StyleSheet.create({
  banner: {
    backgroundColor: "#fff7e6",
    borderBottomWidth: 1,
    borderBottomColor: "#f5dfae",
    paddingHorizontal: spacing.md,
    paddingVertical: 10,
    gap: 3,
  },
  title: { fontSize: 12.5, fontWeight: "700", color: "#8a5a00" },
  copy: { fontSize: 12, lineHeight: 17, color: "#8a5a00" },
  meta: { fontSize: 11.5, lineHeight: 16, color: "#8a5a00", marginTop: 2 },
  link: { fontSize: 12, fontWeight: "700", color: colors.redText, marginTop: 4, textDecorationLine: "underline" },
});
