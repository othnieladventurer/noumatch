import React from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";

import { colors, radius, spacing, useThemedStyles, useTypography } from "../theme";

type Props = {
  needsPhoto: boolean;
  photoMessage: string;
  needsBio: boolean;
  bioMessage: string;
  onEditPhoto: () => void;
  onEditBio: () => void;
};

/**
 * Blocked discovery screen shown when an admin asked the user to change the
 * profile photo or bio (photo_review_required / bio_review_required), or when
 * the bio is still empty. Mirrors the web CenterBlock gate and keeps the road
 * open to the profile editor so the user can fix the reported item.
 */
export function ProfileReviewBlocked({
  needsPhoto,
  photoMessage,
  needsBio,
  bioMessage,
  onEditPhoto,
  onEditBio,
}: Props) {
  const styles = useThemedStyles(baseStyles);
  const type = useTypography();

  const title =
    needsPhoto && needsBio
      ? "Veuillez compléter votre profil avant de continuer"
      : needsPhoto
        ? "Veuillez mettre à jour votre photo de profil"
        : "Veuillez ajouter une bio avant de continuer";

  return (
    <ScrollView contentContainerStyle={styles.wrap} showsVerticalScrollIndicator={false}>
      <View style={styles.card}>
        <View style={styles.icon}>
          <Text style={styles.iconText}>!</Text>
        </View>
        <Text style={[type.h1, styles.title]}>{title}</Text>

        {needsPhoto ? (
          <View style={styles.item}>
            <Text style={styles.itemLabel}>Photo de profil</Text>
            <Text style={styles.itemText}>{photoMessage}</Text>
          </View>
        ) : null}

        {needsBio ? (
          <View style={styles.item}>
            <Text style={styles.itemLabel}>Bio</Text>
            <Text style={styles.itemText}>{bioMessage}</Text>
          </View>
        ) : null}

        <View style={styles.actions}>
          {needsPhoto ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Mettre à jour ma photo"
              onPress={onEditPhoto}
              style={({ pressed }) => [styles.primaryButton, pressed && styles.pressed]}
            >
              <Text style={styles.primaryText}>Mettre à jour ma photo</Text>
            </Pressable>
          ) : null}
          {needsBio ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={needsPhoto ? "Ajouter ma bio" : "Mettre à jour ma bio"}
              onPress={onEditBio}
              style={({ pressed }) => [
                needsPhoto ? styles.secondaryButton : styles.primaryButton,
                pressed && styles.pressed,
              ]}
            >
              <Text style={needsPhoto ? styles.secondaryText : styles.primaryText}>
                {needsPhoto ? "Ajouter ma bio" : "Mettre à jour ma bio"}
              </Text>
            </Pressable>
          ) : null}
        </View>

        <Text style={styles.hint}>
          Dès que vous enregistrez la modification, la découverte se débloque automatiquement.
        </Text>
      </View>
    </ScrollView>
  );
}

const baseStyles = StyleSheet.create({
  wrap: {
    flexGrow: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.xl,
    backgroundColor: "#FFF0F3",
  },
  card: {
    width: "100%",
    maxWidth: 430,
    backgroundColor: colors.white,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.border,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.xl,
  },
  icon: {
    alignSelf: "center",
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: colors.pinkSoft,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: spacing.md,
  },
  iconText: { fontSize: 28, fontWeight: "800", color: colors.red },
  title: { textAlign: "center", marginBottom: spacing.md },
  item: {
    backgroundColor: colors.cream,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 12,
    marginBottom: spacing.sm,
  },
  itemLabel: { fontSize: 13, fontWeight: "700", color: colors.ink, marginBottom: 4 },
  itemText: { fontSize: 12.5, lineHeight: 19, color: colors.muted },
  actions: { gap: spacing.sm, marginTop: spacing.md },
  primaryButton: {
    minHeight: 48,
    borderRadius: radius.pill,
    backgroundColor: colors.red,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: spacing.lg,
  },
  primaryText: { color: colors.white, fontSize: 14, fontWeight: "700" },
  secondaryButton: {
    minHeight: 48,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.white,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: spacing.lg,
  },
  secondaryText: { color: colors.redText, fontSize: 14, fontWeight: "700" },
  hint: { fontSize: 12, lineHeight: 18, color: colors.muted, textAlign: "center", marginTop: spacing.md },
  pressed: { opacity: 0.75 },
});
