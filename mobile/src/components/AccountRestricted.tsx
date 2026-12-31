import React from "react";
import { Linking, Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useAuth } from "../auth/AuthProvider";
import { colors, radius, spacing, useThemedStyles, useTypography } from "../theme";

export const SUPPORT_EMAIL = "support@noumatch.com";

/** "12 mars 2026 à 14:30" — empty when the value is missing or invalid. */
export function formatRestrictionDate(value?: string | null): string {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString("fr-FR", {
    day: "numeric",
    month: "long",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function supportMailto(subject: string): string {
  return `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(subject)}`;
}

/**
 * Full-screen notice for a hard account restriction (temporary suspension or
 * permanent ban). It shows the reason and end date when the API sends them, and
 * gives the user a way to contact support. A shadow ban stays silent by design.
 */
export function AccountRestrictedOverlay() {
  const { accountNotice, clearAccountNotice, signOut } = useAuth();
  const insets = useSafeAreaInsets();
  const styles = useThemedStyles(baseStyles);
  const type = useTypography();

  if (accountNotice?.code !== "account_restricted") return null;

  const label = accountNotice.actionTypeLabel?.trim();
  const reason = accountNotice.reason?.trim();
  const expires = formatRestrictionDate(accountNotice.expiresAt);

  const contact = () => {
    const subject = `NouMatch — Compte restreint${reason ? ` : ${reason}` : ""}`;
    void Linking.openURL(supportMailto(subject.slice(0, 180))).catch(() => undefined);
  };

  return (
    <View style={[styles.overlay, { paddingTop: insets.top + spacing.xl, paddingBottom: insets.bottom + spacing.lg }]}>
      <View style={styles.card}>
        <Text style={type.eyebrow}>Accès suspendu</Text>
        <Text style={[type.h1, styles.title]}>Compte restreint</Text>
        <Text style={styles.copy}>
          Vous ne pouvez pas accéder à NouMatch pendant cette restriction.
        </Text>

        {label ? (
          <View style={styles.detailRow}>
            <Text style={styles.detailLabel}>Type</Text>
            <Text style={styles.detailValue}>{label}</Text>
          </View>
        ) : null}
        {reason ? (
          <View style={styles.detailRow}>
            <Text style={styles.detailLabel}>Raison</Text>
            <Text style={styles.detailValue}>{reason}</Text>
          </View>
        ) : null}
        {expires ? (
          <View style={styles.detailRow}>
            <Text style={styles.detailLabel}>Fin de la restriction</Text>
            <Text style={styles.detailValue}>{expires}</Text>
          </View>
        ) : (
          <View style={styles.detailRow}>
            <Text style={styles.detailLabel}>Durée</Text>
            <Text style={styles.detailValue}>Jusqu’à nouvel ordre</Text>
          </View>
        )}

        <Text style={styles.appeal}>
          Vous pensez qu’il s’agit d’une erreur ? Écrivez au support pour demander un examen.
        </Text>

        <Pressable
          accessibilityRole="link"
          accessibilityLabel="Contacter le support"
          onPress={contact}
          style={({ pressed }) => [styles.primaryButton, pressed && styles.pressed]}
        >
          <Text style={styles.primaryText}>Contacter le support</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Fermer"
          onPress={() => {
            void signOut();
            clearAccountNotice();
          }}
          style={({ pressed }) => [styles.secondaryButton, pressed && styles.pressed]}
        >
          <Text style={styles.secondaryText}>Retour à la connexion</Text>
        </Pressable>
      </View>
    </View>
  );
}

const baseStyles = StyleSheet.create({
  overlay: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: colors.cream,
    paddingHorizontal: spacing.lg,
    justifyContent: "center",
    zIndex: 1000,
  },
  card: {
    backgroundColor: colors.white,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    padding: spacing.lg,
  },
  title: { marginTop: 6, marginBottom: spacing.sm },
  copy: { fontSize: 13.5, lineHeight: 20, color: colors.muted, marginBottom: spacing.md },
  detailRow: { marginBottom: spacing.sm },
  detailLabel: { fontSize: 11, fontWeight: "700", color: colors.muted, marginBottom: 2 },
  detailValue: { fontSize: 13.5, lineHeight: 19.5, color: colors.ink },
  appeal: { fontSize: 12.5, lineHeight: 18.5, color: colors.muted, marginTop: spacing.xs, marginBottom: spacing.md },
  primaryButton: {
    minHeight: 46,
    borderRadius: radius.pill,
    backgroundColor: colors.red,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: spacing.lg,
  },
  primaryText: { color: colors.white, fontSize: 13.5, fontWeight: "700" },
  secondaryButton: { minHeight: 44, alignItems: "center", justifyContent: "center", marginTop: spacing.sm },
  secondaryText: { color: colors.redText, fontSize: 13, fontWeight: "600" },
  pressed: { opacity: 0.75 },
});
