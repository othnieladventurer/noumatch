import { Ionicons } from "@expo/vector-icons";
import * as ImagePicker from "expo-image-picker";
import { router, useLocalSearchParams } from "expo-router";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Dimensions,
  Image,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import {
  deleteMyAccount,
  deleteProfilePhoto,
  displayName,
  fetchProfileById,
  fetchUserPhotos,
  mediaUrl,
  profilePhoto,
  saveProfilePrompts,
  setMainPhoto,
  updateMyProfileForm,
  uploadProfilePhotos,
  type ProfilePhoto,
  type UserProfile,
} from "../api/app";
import { apiErrorMessage } from "../api/client";
import { useAuth } from "../auth/AuthProvider";
import { AppChrome } from "../components/AppChrome";
import { useTheme, useThemedStyles } from "../theme";

const { height: WINDOW_HEIGHT, width: WINDOW_WIDTH } = Dimensions.get("window");
const GALLERY_HEIGHT = Math.round(WINDOW_HEIGHT * 0.5);

const PROMPT_OPTIONS = [
  "Ce qui me fait toujours sourire...",
  "La chose qui me rend unique c'est...",
  "Mon plat haïtien préféré c'est...",
  "Pour moi, une relation parfaite c'est...",
  "Je suis passionné(e) par...",
  "Mon plus grand rêve en Haïti...",
  "Le truc que peu de gens savent sur moi...",
  "Ce que je cherche vraiment c'est...",
  "Un fait amusant sur moi...",
  "Ce que j'aime faire le week-end...",
];

type Form = {
  first_name: string;
  last_name: string;
  bio: string;
  birth_date: string;
  gender: string;
  location: string;
  height: string;
  passions: string;
  career: string;
  education: string;
  hobbies: string;
  favorite_music: string;
};

const EMPTY_FORM: Form = {
  first_name: "",
  last_name: "",
  bio: "",
  birth_date: "",
  gender: "",
  location: "",
  height: "",
  passions: "",
  career: "",
  education: "",
  hobbies: "",
  favorite_music: "",
};

function ageFromBirthDate(value?: string): number | null {
  if (!value) return null;
  const birth = new Date(value);
  if (Number.isNaN(birth.getTime())) return null;
  const today = new Date();
  let age = today.getFullYear() - birth.getFullYear();
  const month = today.getMonth() - birth.getMonth();
  if (month < 0 || (month === 0 && today.getDate() < birth.getDate())) age -= 1;
  return age;
}

const chipsOf = (value?: string) =>
  (value ?? "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);

type IoniconName = React.ComponentProps<typeof Ionicons>["name"];

function SectionLabel({ icon, label }: { icon: IoniconName; label: string }) {
  const styles = useThemedStyles(baseStyles);
  const { colors: theme } = useTheme();
  return (
    <View style={styles.sectionLabelRow}>
      <Ionicons name={icon} size={15} color={theme.redText} />
      <Text style={styles.sectionLabel}>{label}</Text>
    </View>
  );
}

/**
 * Port of frontend/src/pages/Profile.jsx — gallery, inline editor, photo manager,
 * prompts, account control and the exact `.profile-*` values from its stylesheet.
 */
export default function MyProfileScreen() {
  const insets = useSafeAreaInsets();
  const { user, signOut, reload } = useAuth();
  const params = useLocalSearchParams<{ edit?: string }>();
  const styles = useThemedStyles(baseStyles);
  const { colors } = useTheme();
  const meId = (user as { id?: number } | null)?.id;

  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [photos, setPhotos] = useState<ProfilePhoto[]>([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState(false);
  const [form, setForm] = useState<Form>(EMPTY_FORM);
  const [pickedPhoto, setPickedPhoto] = useState<{ uri: string; name: string; type: string } | null>(null);
  const [activePhoto, setActivePhoto] = useState(0);

  const [prompts, setPrompts] = useState<{ question: string; answer: string }[]>([]);
  const [savingPrompts, setSavingPrompts] = useState(false);

  const [photoModalOpen, setPhotoModalOpen] = useState(false);
  const [modalIndex, setModalIndex] = useState(0);
  const viewerRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const [photoToDelete, setPhotoToDelete] = useState<ProfilePhoto | null>(null);
  const [deleteAccountOpen, setDeleteAccountOpen] = useState(false);
  const [deletingAccount, setDeletingAccount] = useState(false);

  const load = useCallback(async () => {
    if (!meId) {
      setLoading(false);
      return;
    }
    try {
      const [data, gallery] = await Promise.all([fetchProfileById(meId), fetchUserPhotos(meId)]);
      setProfile(data);
      setPhotos(gallery);
      setPrompts(Array.isArray(data.profile_prompts) ? data.profile_prompts.slice(0, 3) : []);
      setForm({
        first_name: data.first_name ?? "",
        last_name: data.last_name ?? "",
        bio: data.bio ?? "",
        birth_date: (data.birth_date ?? "").slice(0, 10),
        gender: data.gender ?? "",
        location: data.location ?? data.city ?? "",
        height: data.height ? String(data.height) : "",
        passions: data.passions ?? "",
        career: data.career ?? "",
        education: data.education ?? "",
        hobbies: data.hobbies ?? "",
        favorite_music: data.favorite_music ?? "",
      });
    } catch (loadError) {
      setError(apiErrorMessage(loadError, "Impossible de charger votre profil."));
    } finally {
      setLoading(false);
    }
  }, [meId]);

  useEffect(() => {
    void load();
  }, [load]);

  // Arriving from the blocked discovery screen opens the editor directly.
  useEffect(() => {
    if (params.edit === "1" && profile) setEditing(true);
  }, [params.edit, profile]);

  // getAllPhotos(): main photo first, gallery photos after (deduped).
  const gallery = useMemo(() => {
    const list: string[] = [];
    const main = pickedPhoto?.uri ?? profilePhoto(profile) ?? profilePhoto(user as unknown as UserProfile);
    if (main) list.push(main);
    photos.forEach((photo) => {
      const url = mediaUrl(photo.image ?? photo.image_url);
      if (url && !list.includes(url)) list.push(url);
    });
    return list;
  }, [photos, pickedPhoto, profile, user]);

  const currentPhoto = gallery[activePhoto] ?? gallery[0] ?? null;
  const age = ageFromBirthDate(profile?.birth_date) ?? profile?.age ?? null;

  useEffect(() => {
    if (!photoModalOpen) return;
    const timer = setTimeout(() => {
      viewerRef.current?.scrollTo({ x: modalIndex * WINDOW_WIDTH, animated: false });
    }, 30);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [photoModalOpen]);

  const scrollViewerTo = (index: number) => {
    const count = gallery.length;
    if (!count) return;
    const next = ((index % count) + count) % count;
    setModalIndex(next);
    viewerRef.current?.scrollTo({ x: next * WINDOW_WIDTH, animated: true });
  };

  const setField = (key: keyof Form, value: string) => setForm((prev) => ({ ...prev, [key]: value }));

  const handleSave = async () => {
    setSaving(true);
    setError("");
    try {
      const updated = await updateMyProfileForm(
        {
          bio: form.bio,
          first_name: form.first_name,
          last_name: form.last_name,
          birth_date: form.birth_date || null,
          gender: form.gender || null,
          location: form.location,
          height: form.height ? Number(form.height) : null,
          passions: form.passions,
          career: form.career,
          education: form.education,
          hobbies: form.hobbies,
          favorite_music: form.favorite_music,
        },
        pickedPhoto ?? undefined,
      );
      setProfile((prev) => ({ ...(prev ?? {}), ...updated }));
      setPickedPhoto(null);
      setEditing(false);
      await load();
      void reload();
      setSuccess(true);
      setTimeout(() => setSuccess(false), 3000);
    } catch (saveError) {
      setError(apiErrorMessage(saveError, "Impossible d'enregistrer les modifications."));
    } finally {
      setSaving(false);
    }
  };

  const pickMainPhoto = async () => {
    const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], quality: 0.9 });
    if (result.canceled || !result.assets?.[0]) return;
    const asset = result.assets[0];
    setPickedPhoto({
      uri: asset.uri,
      name: asset.fileName ?? "profile.jpg",
      type: asset.mimeType ?? "image/jpeg",
    });
    setActivePhoto(0);
  };

  const uploadPhotos = async () => {
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ["images"],
      allowsMultipleSelection: true,
      quality: 0.9,
    });
    if (result.canceled || !result.assets?.length) return;
    setUploading(true);
    try {
      await uploadProfilePhotos(
        result.assets.map((asset, index) => ({
          uri: asset.uri,
          name: asset.fileName ?? `photo_${index}.jpg`,
          type: asset.mimeType ?? "image/jpeg",
        })),
      );
      await load();
      void reload();
    } catch (uploadError) {
      setError(apiErrorMessage(uploadError, "Échec du téléchargement des photos"));
    } finally {
      setUploading(false);
    }
  };

  const confirmDeletePhoto = async () => {
    if (!photoToDelete) return;
    try {
      await deleteProfilePhoto(photoToDelete.id);
      setPhotoToDelete(null);
      setActivePhoto(0);
      await load();
      void reload();
    } catch (deleteError) {
      setError(apiErrorMessage(deleteError, "Impossible de supprimer la photo"));
    }
  };

  const handleSetMain = async (photo: ProfilePhoto) => {
    try {
      await setMainPhoto(photo.id);
      setActivePhoto(0);
      await load();
      void reload();
    } catch (mainError) {
      setError(apiErrorMessage(mainError, "Impossible de définir la photo principale"));
    }
  };

  const savePrompts = async () => {
    setSavingPrompts(true);
    try {
      await saveProfilePrompts(prompts);
      await load();
    } catch (promptError) {
      setError(apiErrorMessage(promptError, "Impossible de sauvegarder les prompts"));
    } finally {
      setSavingPrompts(false);
    }
  };

  const addOrUpdatePrompt = (question: string, answer: string) => {
    setPrompts((prev) => {
      const exists = prev.find((item) => item.question === question);
      if (exists) return prev.map((item) => (item.question === question ? { ...item, answer } : item));
      if (prev.length >= 3) return prev;
      return [...prev, { question, answer }];
    });
  };

  const confirmDeleteAccount = async () => {
    setDeletingAccount(true);
    try {
      await deleteMyAccount();
      setDeleteAccountOpen(false);
      await signOut();
    } catch (deleteError) {
      setError(apiErrorMessage(deleteError, "Impossible de supprimer le compte."));
      setDeletingAccount(false);
    }
  };

  if (loading) {
    return (
      <AppChrome active="me">
        <View style={styles.centered}>
          <ActivityIndicator color={colors.red} />
        </View>
      </AppChrome>
    );
  }

  return (
    <AppChrome active="me">
      <View style={styles.page}>
        <ScrollView contentContainerStyle={{ paddingBottom: 40 }} showsVerticalScrollIndicator={false}>
          {/* photo-gallery */}
          <View style={styles.gallery}>
            {currentPhoto ? (
              <Pressable
                style={StyleSheet.absoluteFill}
                onPress={() => {
                  if (editing) return;
                  setModalIndex(activePhoto);
                  setPhotoModalOpen(true);
                }}
              >
                <Image source={{ uri: currentPhoto }} style={styles.mainPhoto} resizeMode="cover" />
              </Pressable>
            ) : null}

            <Pressable style={[styles.topbarBtn, styles.backBtn]} onPress={() => router.back()} accessibilityLabel="Retour">
              <Ionicons name="chevron-back" size={22} color="#1A1A2E" />
            </Pressable>

            {!editing ? (
              <Pressable style={[styles.topbarBtn, styles.editBtn]} onPress={() => setEditing(true)} accessibilityLabel="Modifier">
                <Ionicons name="pencil" size={19} color="#1A1A2E" />
              </Pressable>
            ) : (
              <Pressable
                style={[styles.saveBtn, saving && { opacity: 0.6 }]}
                onPress={() => void handleSave()}
                disabled={saving}
              >
                <Ionicons name="checkmark" size={17} color="#fff" />
                <Text style={styles.saveBtnText}>{saving ? "Enregistrement..." : "Enregistrer"}</Text>
              </Pressable>
            )}

            {gallery.length > 1 ? (
              <View style={styles.dots} pointerEvents="box-none">
                {gallery.map((_, index) => (
                  <Pressable
                    key={index}
                    onPress={() => setActivePhoto(index)}
                    hitSlop={8}
                    style={[
                      styles.dot,
                      { width: index === activePhoto ? 22 : 8 },
                      index === activePhoto && styles.dotActive,
                    ]}
                  />
                ))}
              </View>
            ) : null}

            {editing ? (
              <Pressable style={styles.miniUpload} onPress={() => void pickMainPhoto()}>
                <Ionicons name="camera" size={15} color="#FF2D55" />
                <Text style={styles.miniUploadText}>Changer la photo principale</Text>
              </Pressable>
            ) : null}
          </View>

          {profile?.photo_review_required || profile?.bio_review_required ? (
            <View style={styles.reviewNotice}>
              {profile?.photo_review_required ? (
                <Text style={styles.reviewNoticeText}>
                  Photo à mettre à jour :{" "}
                  {String(profile.photo_review_reason ?? "").trim() || "Merci de télécharger une nouvelle photo de profil."}
                </Text>
              ) : null}
              {profile?.bio_review_required ? (
                <Text style={styles.reviewNoticeText}>
                  Bio à mettre à jour :{" "}
                  {String(profile.bio_review_reason ?? "").trim() || "Merci de modifier votre bio."}
                </Text>
              ) : null}
            </View>
          ) : null}

          {error ? <Text style={styles.error}>{error}</Text> : null}
          {success ? (
            <View style={styles.successBanner}>
              <Text style={styles.successText}>✓ Profil mis à jour !</Text>
            </View>
          ) : null}

          <View style={styles.content}>
            {/* Name lives on the card, like the profile detail screen. */}
            <View style={styles.cardHeader}>
              <View style={styles.cardNameRow}>
                <Text style={styles.cardName} numberOfLines={1}>
                  {displayName(profile ?? (user as unknown as UserProfile))}
                  {age ? `, ${age}` : ""}
                </Text>
                {profile?.is_verified ? (
                  <View style={styles.verifiedPill}>
                    <Ionicons name="checkmark-circle" size={14} color={colors.success} />
                    <Text style={styles.verifiedPillText}>Vérifié</Text>
                  </View>
                ) : (
                  <View style={styles.unverifiedPill}>
                    <Ionicons name="time-outline" size={13} color={colors.muted} />
                    <Text style={styles.unverifiedPillText}>Non vérifié</Text>
                  </View>
                )}
              </View>
              {profile?.location ? (
                <View style={styles.cardCityRow}>
                  <Ionicons name="location" size={14} color={colors.redText} />
                  <Text style={styles.cardCity}>{profile.location}</Text>
                </View>
              ) : null}
            </View>

            <View style={styles.divider} />

            {/* À propos de toi */}
            <View style={styles.section}>
              <SectionLabel icon="heart" label="À propos de toi" />

              {!editing ? (
                <>
                  <Text style={styles.bio}>{profile?.bio || "Tu n’as pas encore ajouté de bio."}</Text>

                  <View style={styles.infoChips}>
                    {profile?.gender ? (
                      <View style={styles.infoChip}>
                        <Ionicons
                          name={profile.gender === "male" ? "male" : profile.gender === "female" ? "female" : "person-outline"}
                          size={13}
                          color={colors.redText}
                        />
                        <Text style={styles.infoChipText}>
                          {profile.gender === "male" ? "Homme" : profile.gender === "female" ? "Femme" : profile.gender}
                        </Text>
                      </View>
                    ) : null}
                    {profile?.height ? (
                      <View style={styles.infoChip}>
                        <Ionicons name="resize-outline" size={13} color={colors.redText} />
                        <Text style={styles.infoChipText}>{profile.height} cm</Text>
                      </View>
                    ) : null}
                    {age ? (
                      <View style={styles.infoChip}>
                        <Ionicons name="calendar-outline" size={13} color={colors.redText} />
                        <Text style={styles.infoChipText}>{age} ans</Text>
                      </View>
                    ) : null}
                  </View>
                </>
              ) : (
                <View style={{ gap: 12 }}>
                  <View>
                    <View style={styles.labelRow}>
                      <Text style={styles.label}>Bio</Text>
                      <Pressable onPress={() => setField("bio", "")}>
                        <Text style={styles.clearBio}>Effacer la bio</Text>
                      </Pressable>
                    </View>
                    <TextInput
                      value={form.bio}
                      onChangeText={(value) => setField("bio", value)}
                      multiline
                      placeholder="Parle de toi..."
                      placeholderTextColor={colors.placeholder}
                      style={[styles.input, styles.inputArea]}
                    />
                  </View>

                  <View style={styles.twoCols}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.label}>Prénom</Text>
                      <TextInput value={form.first_name} onChangeText={(v) => setField("first_name", v)} style={styles.input} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.label}>Nom</Text>
                      <TextInput value={form.last_name} onChangeText={(v) => setField("last_name", v)} style={styles.input} />
                    </View>
                  </View>

                  <View style={styles.twoCols}>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.label}>Date de naissance</Text>
                      <TextInput
                        value={form.birth_date}
                        onChangeText={(v) => setField("birth_date", v)}
                        placeholder="AAAA-MM-JJ"
                        placeholderTextColor={colors.placeholder}
                        style={styles.input}
                      />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.label}>Taille (cm)</Text>
                      <TextInput
                        value={form.height}
                        onChangeText={(v) => setField("height", v.replace(/[^0-9]/g, ""))}
                        keyboardType="number-pad"
                        placeholder="ex. 175"
                        placeholderTextColor={colors.placeholder}
                        style={styles.input}
                      />
                    </View>
                  </View>

                  <View>
                    <Text style={styles.label}>Genre</Text>
                    <View style={{ flexDirection: "row", gap: 8 }}>
                      {[
                        { value: "male", label: "Homme" },
                        { value: "female", label: "Femme" },
                        { value: "other", label: "Autre" },
                      ].map((option) => (
                        <Pressable
                          key={option.value}
                          onPress={() => setField("gender", option.value)}
                          style={[styles.genderChip, form.gender === option.value && styles.genderChipActive]}
                        >
                          <Text style={[styles.genderText, form.gender === option.value && { color: "#fff" }]}>
                            {option.label}
                          </Text>
                        </Pressable>
                      ))}
                    </View>
                  </View>

                  <View>
                    <Text style={styles.label}>Ville</Text>
                    <TextInput
                      value={form.location}
                      onChangeText={(v) => setField("location", v)}
                      placeholder="Ville, pays"
                      placeholderTextColor={colors.placeholder}
                      style={styles.input}
                    />
                  </View>
                </View>
              )}
            </View>

            {/* Tes photos */}
            {!editing ? (
              <>
                <View style={styles.divider} />
                <View style={styles.section}>
                  <SectionLabel icon="images-outline" label={`Tes photos (${photos.length}/10)`} />

                {uploading ? (
                  <View style={{ alignItems: "center", paddingVertical: 12 }}>
                    <ActivityIndicator color={colors.red} />
                    <Text style={{ marginTop: 8, color: "#6c757d" }}>Envoi des photos...</Text>
                  </View>
                ) : null}

                <View style={styles.photoGrid}>
                  {photos.map((photo) => {
                    const uri = mediaUrl(photo.image ?? photo.image_url);
                    if (!uri) return null;
                    return (
                      <View key={photo.id} style={styles.galleryItem}>
                        <Image source={{ uri }} style={styles.galleryItemImage} />
                        <View style={styles.galleryItemActions}>
                          <Pressable
                            style={styles.galleryItemBtn}
                            onPress={() => void handleSetMain(photo)}
                            accessibilityLabel="Définir comme photo principale"
                          >
                            <Ionicons name="star" size={14} color="#FF2D55" />
                          </Pressable>
                          <Pressable
                            style={styles.galleryItemBtn}
                            onPress={() => setPhotoToDelete(photo)}
                            accessibilityLabel="Supprimer la photo"
                          >
                            <Ionicons name="trash-outline" size={14} color="#dc3545" />
                          </Pressable>
                        </View>
                      </View>
                    );
                  })}

                  {photos.length < 10 ? (
                    <Pressable style={styles.uploadPlaceholder} onPress={() => void uploadPhotos()}>
                      <Ionicons name="add" size={22} color="#FF2D55" />
                      <Text style={styles.uploadLabel}>Ajouter</Text>
                      <Text style={styles.uploadLeft}>{10 - photos.length} restantes</Text>
                    </Pressable>
                  ) : null}
                </View>
                </View>
              </>
            ) : null}

            {/* Travail & études */}
            {profile?.career || profile?.education || editing ? (
              <>
                <View style={styles.divider} />
                <View style={styles.section}>
                  <SectionLabel icon="briefcase-outline" label="Travail & études" />
                {!editing ? (
                  <View style={{ gap: 9 }}>
                    {profile?.career ? (
                      <View style={styles.lineRow}>
                        <Ionicons name="briefcase-outline" size={15} color={colors.redText} />
                        <Text style={styles.lineText}>{profile.career}</Text>
                      </View>
                    ) : null}
                    {profile?.education ? (
                      <View style={styles.lineRow}>
                        <Ionicons name="school-outline" size={15} color={colors.redText} />
                        <Text style={styles.lineText}>{profile.education}</Text>
                      </View>
                    ) : null}
                  </View>
                ) : (
                  <View style={{ gap: 12 }}>
                    <View>
                      <Text style={styles.label}>Métier</Text>
                      <TextInput
                        value={form.career}
                        onChangeText={(v) => setField("career", v)}
                        placeholder="ex. Développeur"
                        placeholderTextColor={colors.placeholder}
                        style={styles.input}
                      />
                    </View>
                    <View>
                      <Text style={styles.label}>Études</Text>
                      <TextInput
                        value={form.education}
                        onChangeText={(v) => setField("education", v)}
                        placeholder="ex. Université"
                        placeholderTextColor={colors.placeholder}
                        style={styles.input}
                      />
                    </View>
                  </View>
                )}
                </View>
              </>
            ) : null}

            {/* Centres d’intérêt */}
            {profile?.passions || profile?.hobbies || profile?.favorite_music || editing ? (
              <>
                <View style={styles.divider} />
                <View style={styles.section}>
                  <SectionLabel icon="sparkles-outline" label="Centres d’intérêt" />
                {!editing ? (
                  <>
                    {profile?.passions ? (
                      <View style={{ marginBottom: 12 }}>
                        <Text style={styles.interestHeading}>Passions</Text>
                        <View style={styles.interestTags}>
                          {chipsOf(profile.passions).map((item, index) => (
                            <View key={index} style={[styles.interestTag, styles.passionTag]}>
                              <Text style={styles.interestText}>{item}</Text>
                            </View>
                          ))}
                        </View>
                      </View>
                    ) : null}
                    {profile?.hobbies ? (
                      <View style={{ marginBottom: 12 }}>
                        <Text style={styles.interestHeading}>Loisirs</Text>
                        <View style={styles.interestTags}>
                          {chipsOf(profile.hobbies).map((item, index) => (
                            <View key={index} style={[styles.interestTag, styles.hobbyTag]}>
                              <Text style={styles.interestText}>{item}</Text>
                            </View>
                          ))}
                        </View>
                      </View>
                    ) : null}
                    {profile?.favorite_music ? (
                      <View style={{ marginBottom: 8 }}>
                        <Text style={styles.interestHeading}>Ambiance musicale</Text>
                        <View style={styles.interestTags}>
                          {chipsOf(profile.favorite_music).map((item, index) => (
                            <View key={index} style={[styles.interestTag, styles.musicTag]}>
                              <Text style={styles.interestText}>{item}</Text>
                            </View>
                          ))}
                        </View>
                      </View>
                    ) : null}
                  </>
                ) : (
                  <View style={{ gap: 12 }}>
                    <EditableInterests
                      label="Passions"
                      value={form.passions}
                      onChange={(v) => setField("passions", v)}
                      tagStyle={styles.passionTag}
                    />
                    <EditableInterests
                      label="Loisirs"
                      value={form.hobbies}
                      onChange={(v) => setField("hobbies", v)}
                      tagStyle={styles.hobbyTag}
                    />
                    <EditableInterests
                      label="Musique préférée"
                      value={form.favorite_music}
                      onChange={(v) => setField("favorite_music", v)}
                      tagStyle={styles.musicTag}
                    />
                  </View>
                )}
                </View>
              </>
            ) : null}

            {/* Prompts */}
            <View style={styles.divider} />
            <View style={styles.section}>
              <SectionLabel icon="chatbubble-ellipses-outline" label="Partage quelque chose sur toi" />
              <Text style={styles.promptHelp}>
                Choisis jusqu'à 3 questions et réponds-y. Elles apparaîtront sur ton profil.
              </Text>

              <View style={{ gap: 10, marginBottom: 16 }}>
                {prompts.map((item) => (
                  <View key={item.question} style={styles.promptCard}>
                    <Text style={styles.promptQuestion}>{item.question}</Text>
                    <TextInput
                      value={item.answer}
                      onChangeText={(value) => addOrUpdatePrompt(item.question, value)}
                      multiline
                      maxLength={200}
                      placeholder="Ta réponse..."
                      placeholderTextColor={colors.placeholder}
                      style={styles.promptInput}
                    />
                    <Pressable
                      style={styles.promptRemove}
                      onPress={() => setPrompts((prev) => prev.filter((entry) => entry.question !== item.question))}
                    >
                      <Text style={{ fontSize: 14, color: "#999" }}>×</Text>
                    </Pressable>
                  </View>
                ))}
              </View>

              {prompts.length < 3 ? (
                <View>
                  <Text style={styles.promptPickerLabel}>Ajouter une question ({prompts.length}/3)</Text>
                  <View style={{ gap: 6 }}>
                    {PROMPT_OPTIONS.filter((question) => !prompts.find((entry) => entry.question === question)).map(
                      (question) => (
                        <Pressable
                          key={question}
                          style={styles.promptOption}
                          onPress={() => addOrUpdatePrompt(question, "")}
                        >
                          <Text style={styles.promptOptionText}>+ {question}</Text>
                        </Pressable>
                      ),
                    )}
                  </View>
                </View>
              ) : null}

              {prompts.length > 0 ? (
                <Pressable
                  style={[styles.promptSave, savingPrompts && { opacity: 0.6 }]}
                  onPress={() => void savePrompts()}
                  disabled={savingPrompts}
                >
                  <Text style={styles.promptSaveText}>{savingPrompts ? "Sauvegarde..." : "Sauvegarder"}</Text>
                </Pressable>
              ) : null}
            </View>

            {/* Compte */}
            <View style={styles.divider} />
            <View style={styles.section}>
              <SectionLabel icon="shield-checkmark-outline" label="Compte" />
              <View style={styles.accountBox}>
                <Text style={styles.accountTitle}>Supprimer le compte</Text>
                <Text style={styles.accountText}>
                  Supprime ton compte et ses données si tu ne veux plus utiliser NouMatch.
                </Text>
                <Pressable style={styles.deleteAccountBtn} onPress={() => setDeleteAccountOpen(true)}>
                  <Text style={styles.deleteAccountText}>Supprimer mon compte</Text>
                </Pressable>
              </View>
            </View>

            <View style={styles.actionButtons}>
              {editing ? (
                <>
                  <Pressable
                    style={[styles.actionBtn, styles.actionPrimary, saving && { opacity: 0.6 }]}
                    onPress={() => void handleSave()}
                    disabled={saving}
                  >
                    <Text style={styles.actionPrimaryText}>{saving ? "Enregistrement..." : "Enregistrer"}</Text>
                  </Pressable>
                  <Pressable
                    style={[styles.actionBtn, styles.actionSecondary]}
                    onPress={() => {
                      setEditing(false);
                      setPickedPhoto(null);
                      void load();
                    }}
                    disabled={saving}
                  >
                    <Text style={styles.actionSecondaryText}>Annuler</Text>
                  </Pressable>
                </>
              ) : (
                <Pressable style={[styles.actionBtn, styles.actionPrimary]} onPress={() => setEditing(true)}>
                  <Text style={styles.actionPrimaryText}>Modifier le profil</Text>
                </Pressable>
              )}
            </View>

            <Text style={styles.memberSince}>
              Membre depuis{" "}
              {profile?.date_joined ? new Date(profile.date_joined).toLocaleDateString("fr-FR") : "récemment"}
            </Text>
          </View>
        </ScrollView>

        {/* Full size photo */}
        <Modal
          visible={photoModalOpen}
          animationType="fade"
          transparent={false}
          presentationStyle="overFullScreen"
          statusBarTranslucent
          onRequestClose={() => setPhotoModalOpen(false)}
        >
          <View style={styles.viewer}>
            <ScrollView
              ref={viewerRef}
              horizontal
              pagingEnabled
              showsHorizontalScrollIndicator={false}
              onMomentumScrollEnd={(event) => {
                const index = Math.round(event.nativeEvent.contentOffset.x / WINDOW_WIDTH);
                setModalIndex(Math.min(Math.max(index, 0), gallery.length - 1));
              }}
            >
              {gallery.map((uri, index) => (
                <Pressable key={index} style={styles.viewerPage} onPress={() => setPhotoModalOpen(false)}>
                  <Image source={{ uri }} style={styles.viewerImage} resizeMode="contain" />
                </Pressable>
              ))}
            </ScrollView>
            <Pressable style={[styles.viewerClose, { top: insets.top + 16 }]} onPress={() => setPhotoModalOpen(false)}>
              <Text style={{ fontSize: 18 }}>✕</Text>
            </Pressable>
            {gallery.length > 1 ? (
              <>
                <Pressable
                  style={[styles.viewerArrow, { left: 16 }]}
                  onPress={() => scrollViewerTo(modalIndex - 1)}
                  hitSlop={8}
                >
                  <Text style={styles.viewerArrowGlyph}>‹</Text>
                </Pressable>
                <Pressable
                  style={[styles.viewerArrow, { right: 16 }]}
                  onPress={() => scrollViewerTo(modalIndex + 1)}
                  hitSlop={8}
                >
                  <Text style={styles.viewerArrowGlyph}>›</Text>
                </Pressable>
              </>
            ) : null}
            {gallery.length > 1 ? (
              <View style={styles.viewerThumbs}>
                {gallery.map((uri, index) => (
                  <Pressable key={index} onPress={() => setModalIndex(index)} hitSlop={6}>
                    <Image source={{ uri }} style={[styles.viewerThumb, index === modalIndex && styles.viewerThumbActive]} />
                  </Pressable>
                ))}
              </View>
            ) : null}
            <View style={styles.viewerCounter}>
              <Text style={{ color: "#fff", fontSize: 14 }}>
                {modalIndex + 1} / {gallery.length}
              </Text>
            </View>
          </View>
        </Modal>

        {/* Delete photo */}
        <Modal transparent visible={Boolean(photoToDelete)} animationType="fade" onRequestClose={() => setPhotoToDelete(null)}>
          <Pressable style={styles.dialogScrim} onPress={() => setPhotoToDelete(null)}>
            <Pressable style={styles.dialog} onPress={() => undefined}>
              <View style={styles.dialogIcon}>
                <Text style={{ fontSize: 24, color: "#ff4d6d" }}>🗑</Text>
              </View>
              <Text style={styles.dialogTitle}>Supprimer cette photo ?</Text>
              <Text style={styles.dialogText}>Cette photo sera retirée de ta galerie.</Text>
              <View style={styles.dialogActions}>
                <Pressable style={[styles.dialogBtn, styles.dialogCancel]} onPress={() => setPhotoToDelete(null)}>
                  <Text style={{ fontWeight: "600" }}>Annuler</Text>
                </Pressable>
                <Pressable style={[styles.dialogBtn, styles.dialogDelete]} onPress={() => void confirmDeletePhoto()}>
                  <Text style={{ color: "#fff", fontWeight: "700" }}>Supprimer</Text>
                </Pressable>
              </View>
            </Pressable>
          </Pressable>
        </Modal>

        {/* Delete account */}
        <Modal
          transparent
          visible={deleteAccountOpen}
          animationType="fade"
          onRequestClose={() => setDeleteAccountOpen(false)}
        >
          <Pressable style={styles.dialogScrim} onPress={() => setDeleteAccountOpen(false)}>
            <Pressable style={styles.dialog} onPress={() => undefined}>
              <Text style={styles.dialogTitle}>Supprimer ton compte ?</Text>
              <Text style={styles.dialogText}>
                Ton profil, tes photos et tes matchs seront supprimés définitivement. Cette action est irréversible.
              </Text>
              <View style={styles.dialogActions}>
                <Pressable style={[styles.dialogBtn, styles.dialogCancel]} onPress={() => setDeleteAccountOpen(false)}>
                  <Text style={{ fontWeight: "600" }}>Annuler</Text>
                </Pressable>
                <Pressable
                  style={[styles.dialogBtn, styles.dialogDelete, deletingAccount && { opacity: 0.6 }]}
                  onPress={() => void confirmDeleteAccount()}
                  disabled={deletingAccount}
                >
                  <Text style={{ color: "#fff", fontWeight: "700" }}>
                    {deletingAccount ? "Suppression..." : "Supprimer mon compte"}
                  </Text>
                </Pressable>
              </View>
            </Pressable>
          </Pressable>
        </Modal>
      </View>
    </AppChrome>
  );
}

function EditableInterests({
  label,
  value,
  onChange,
  tagStyle,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  tagStyle: object;
}) {
  const styles = useThemedStyles(baseStyles);
  const { colors } = useTheme();
  const chips = chipsOf(value);
  return (
    <View>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        value={value}
        onChangeText={onChange}
        placeholder="Séparer par des virgules"
        placeholderTextColor={colors.placeholder}
        style={styles.input}
      />
      {chips.length > 0 ? (
        <View style={styles.previewBox}>
          <View style={styles.interestTags}>
            {chips.map((item, index) => (
              <View key={index} style={[styles.interestTag, tagStyle]}>
                <Text style={styles.interestText}>{item}</Text>
              </View>
            ))}
          </View>
        </View>
      ) : null}
    </View>
  );
}

const baseStyles = StyleSheet.create({
  page: { flex: 1, backgroundColor: "#f5f7fb" },
  centered: { flex: 1, alignItems: "center", justifyContent: "center", backgroundColor: "#f5f7fb" },

  gallery: {
    width: "100%",
    height: GALLERY_HEIGHT,
    backgroundColor: "#1A1A2E",
    overflow: "hidden",
  },
  mainPhoto: { width: "100%", height: "100%" },

  topbarBtn: {
    position: "absolute",
    top: 12,
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: "rgba(255,255,255,0.92)",
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#000",
    shadowOpacity: 0.16,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
    elevation: 3,
  },
  backBtn: { left: 16 },
  editBtn: { right: 16 },
  saveBtn: {
    position: "absolute",
    top: 12,
    right: 16,
    height: 42,
    borderRadius: 21,
    paddingHorizontal: 16,
    flexDirection: "row",
    gap: 6,
    backgroundColor: "#FF2D55",
    alignItems: "center",
    justifyContent: "center",
    shadowColor: "#000",
    shadowOpacity: 0.16,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 2 },
    elevation: 3,
  },
  saveBtnText: { color: "#fff", fontWeight: "700", fontSize: 12.5 },

  dots: {
    position: "absolute",
    top: 68,
    left: 0,
    right: 0,
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    gap: 6,
  },
  dot: { height: 6, borderRadius: 3, backgroundColor: "rgba(255,255,255,0.5)" },
  dotActive: { backgroundColor: "#fff" },

  miniUpload: {
    position: "absolute",
    left: 20,
    bottom: 44,
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    backgroundColor: "rgba(255,255,255,0.95)",
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 999,
  },
  miniUploadText: { color: "#FF2D55", fontWeight: "700", fontSize: 12.5 },

  content: { backgroundColor: "#fff", borderTopLeftRadius: 26, borderTopRightRadius: 26, marginTop: -24, paddingBottom: 8, overflow: "hidden" },
  cardHeader: { paddingHorizontal: 20, paddingTop: 24, paddingBottom: 4 },
  cardNameRow: { flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" },
  cardName: { flexShrink: 1, fontSize: 25, fontWeight: "800", color: "#1A1A2E", letterSpacing: -0.5 },
  verifiedPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    backgroundColor: "#f0fdf4",
    borderColor: "#bbf7d0",
    borderWidth: 1,
    borderRadius: 20,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  verifiedPillText: { color: "#15803d", fontSize: 10.5, fontWeight: "700" },
  unverifiedPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 3,
    backgroundColor: "#f8f9fa",
    borderColor: "#e9ecef",
    borderWidth: 1,
    borderRadius: 20,
    paddingHorizontal: 8,
    paddingVertical: 3,
  },
  unverifiedPillText: { color: "#6c757d", fontSize: 10.5, fontWeight: "700" },
  cardCityRow: { flexDirection: "row", alignItems: "center", gap: 4, marginTop: 6 },
  cardCity: { fontSize: 13.5, fontWeight: "500", color: "#6c757d" },

  divider: { height: 1, backgroundColor: "#F0EEE8", marginTop: 20, marginHorizontal: 20 },
  section: { paddingHorizontal: 20, paddingTop: 20 },
  sectionLabelRow: { flexDirection: "row", alignItems: "center", gap: 7, marginBottom: 10 },
  sectionLabel: { fontSize: 11, fontWeight: "800", color: "#FF2D55", letterSpacing: 1.2, textTransform: "uppercase" },
  bio: { fontSize: 14.5, lineHeight: 22.5, color: "#4a4a4a" },
  lineRow: { flexDirection: "row", alignItems: "center", gap: 9, marginBottom: 9 },
  lineText: { fontSize: 13.5, color: "#2d2d2d", flex: 1 },

  infoChips: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 16 },
  infoChip: {
    backgroundColor: "#F8F5F0",
    paddingHorizontal: 13,
    paddingVertical: 8,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: "#E8E5DF",
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
  },
  infoChipText: { color: "#2d2d2d", fontSize: 12.5, fontWeight: "500" },

  labelRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 7 },
  label: { fontSize: 11, fontWeight: "700", letterSpacing: 0.6, textTransform: "uppercase", marginBottom: 7, color: "#475467" },
  clearBio: { color: "#dc3545", fontWeight: "600", fontSize: 12 },
  input: {
    width: "100%",
    minHeight: 48,
    paddingHorizontal: 14,
    paddingVertical: 11,
    borderWidth: 1.5,
    borderColor: "#EAE4E1",
    borderRadius: 14,
    fontSize: 14,
    color: "#101D3A",
    backgroundColor: "#fff",
  },
  inputArea: { minHeight: 96, textAlignVertical: "top" },
  twoCols: { flexDirection: "row", gap: 12 },
  genderChip: { flex: 1, paddingVertical: 11, borderRadius: 14, borderWidth: 1.5, borderColor: "#EAE4E1", alignItems: "center", backgroundColor: "#fff" },
  genderChipActive: { backgroundColor: "#FF2D55", borderColor: "#FF2D55" },
  genderText: { fontSize: 13.5, fontWeight: "600", color: "#475467" },

  photoGrid: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  galleryItem: { width: "30%", aspectRatio: 1, borderRadius: 18, overflow: "hidden", backgroundColor: "#f8f9fa" },
  galleryItemImage: { width: "100%", height: "100%" },
  galleryItemActions: { position: "absolute", top: 6, right: 6, flexDirection: "row", gap: 6 },
  galleryItemBtn: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: "rgba(255,255,255,0.94)",
    alignItems: "center",
    justifyContent: "center",
  },
  uploadPlaceholder: {
    width: "30%",
    aspectRatio: 1,
    borderWidth: 2,
    borderStyle: "dashed",
    borderColor: "#ffc4d0",
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
    gap: 2,
    backgroundColor: "#fff5f7",
  },
  uploadLabel: { fontSize: 12, color: "#6c757d" },
  uploadLeft: { fontSize: 10.5, color: "#adb5bd" },

  interestHeading: {
    fontSize: 11,
    fontWeight: "800",
    color: "#FF2D55",
    letterSpacing: 1.1,
    textTransform: "uppercase",
    marginBottom: 8,
  },
  interestTags: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  interestTag: { paddingHorizontal: 16, paddingVertical: 8, borderRadius: 30, borderWidth: 1, borderColor: "#e9ecef", backgroundColor: "#f8f9fa" },
  passionTag: { borderColor: "#ffd8df", backgroundColor: "#fff6f8" },
  hobbyTag: { borderColor: "#d7ecff", backgroundColor: "#f5fbff" },
  musicTag: { borderColor: "#efe2ff", backgroundColor: "#faf7ff" },
  interestText: { fontSize: 12.5, color: "#2d2d2d", fontWeight: "500" },
  previewBox: { marginTop: 10, padding: 10, borderRadius: 12, borderWidth: 1, borderStyle: "dashed", borderColor: "#e5e7eb", backgroundColor: "#fafafa" },

  promptHelp: { fontSize: 12, color: "#999", marginBottom: 16 },
  promptCard: { backgroundColor: "#FAF8F4", borderWidth: 1, borderColor: "#E8E5DF", borderRadius: 16, padding: 15 },
  promptQuestion: { fontSize: 11, fontWeight: "700", color: "#999", marginBottom: 6, textTransform: "uppercase", letterSpacing: 0.6 },
  promptInput: { fontSize: 12.5, color: "#1A1A2E", minHeight: 40, textAlignVertical: "top", padding: 0 },
  promptRemove: { position: "absolute", top: 10, right: 12 },
  promptPickerLabel: { fontSize: 11, color: "#999", marginBottom: 8 },
  promptOption: { borderWidth: 1, borderColor: "#E8E5DF", borderRadius: 999, paddingHorizontal: 16, paddingVertical: 8, backgroundColor: "#fff" },
  promptOptionText: { fontSize: 12, color: "#1A1A2E" },
  promptSave: { marginTop: 16, alignSelf: "flex-start", backgroundColor: "#FF2D55", borderRadius: 999, paddingHorizontal: 24, paddingVertical: 10 },
  promptSaveText: { color: "#fff", fontSize: 12.5, fontWeight: "600" },

  accountBox: {
    borderWidth: 1,
    borderColor: "#EAE4E1",
    borderRadius: 18,
    padding: 16,
    backgroundColor: "#FAF8F4",
  },
  accountTitle: { fontWeight: "700", fontSize: 14, color: "#1A1A2E" },
  accountText: { color: "#6c757d", lineHeight: 19.5, marginTop: 4, fontSize: 13 },
  deleteAccountBtn: {
    marginTop: 14,
    alignSelf: "flex-start",
    minWidth: 180,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: "#f0cfd7",
    backgroundColor: "#fff",
    paddingVertical: 12,
    paddingHorizontal: 18,
    alignItems: "center",
  },
  deleteAccountText: { color: "#D63354", fontWeight: "700" },

  actionButtons: { flexDirection: "row", justifyContent: "center", gap: 10, paddingHorizontal: 20, paddingTop: 22, paddingBottom: 8 },
  actionBtn: { flex: 1, minHeight: 50, borderRadius: 999, paddingHorizontal: 20, alignItems: "center", justifyContent: "center" },
  actionPrimary: { backgroundColor: "#FF2D55" },
  actionPrimaryText: { color: "#fff", fontWeight: "700", fontSize: 13.5 },
  actionSecondary: { backgroundColor: "#fff", borderWidth: 1.5, borderColor: "#EAE4E1" },
  actionSecondaryText: { color: "#475467", fontWeight: "600", fontSize: 13.5 },

  memberSince: { textAlign: "center", color: "#6c757d", fontSize: 12, paddingTop: 10, paddingBottom: 24 },
  error: { color: "#dc3545", fontSize: 12, paddingHorizontal: 18, paddingTop: 12 },
  reviewNotice: { backgroundColor: "#fff7e6", borderColor: "#f5dfae", borderWidth: 1, marginHorizontal: 18, marginTop: 12, padding: 12, borderRadius: 12, gap: 4 },
  reviewNoticeText: { fontSize: 12.5, lineHeight: 18, color: "#8a5a00" },
  successBanner: { backgroundColor: "#d4edda", marginHorizontal: 18, marginTop: 12, padding: 12, borderRadius: 12 },
  successText: { color: "#155724", fontSize: 12.5, fontWeight: "600" },

  viewer: { flex: 1, backgroundColor: "#000" },
  viewerPage: { width: WINDOW_WIDTH, height: "100%", alignItems: "center", justifyContent: "center" },
  viewerImage: { width: WINDOW_WIDTH, height: "100%" },
  viewerClose: {
    position: "absolute",
    right: 16,
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: "#fff",
    alignItems: "center",
    justifyContent: "center",
  },
  viewerArrow: {
    position: "absolute",
    top: "50%",
    marginTop: -25,
    width: 50,
    height: 50,
    borderRadius: 25,
    backgroundColor: "#ff4d6d",
    alignItems: "center",
    justifyContent: "center",
  },
  viewerArrowGlyph: { color: "#fff", fontSize: 22 },
  viewerCounter: { position: "absolute", bottom: 40, backgroundColor: "rgba(0,0,0,0.5)", paddingHorizontal: 16, paddingVertical: 6, borderRadius: 20 },
  viewerThumbs: {
    position: "absolute",
    bottom: 90,
    left: 0,
    right: 0,
    flexDirection: "row",
    justifyContent: "center",
    gap: 8,
  },
  viewerThumb: { width: 40, height: 54, borderRadius: 8, opacity: 0.55, borderWidth: 2, borderColor: "transparent" },
  viewerThumbActive: { opacity: 1, borderColor: "#ff4d6d" },

  dialogScrim: { flex: 1, backgroundColor: "rgba(0,0,0,0.65)", alignItems: "center", justifyContent: "center", padding: 20 },
  dialog: { width: "100%", maxWidth: 420, backgroundColor: "#fff", borderRadius: 22, padding: 24 },
  dialogIcon: {
    width: 70,
    height: 70,
    borderRadius: 35,
    backgroundColor: "#fff0f3",
    alignSelf: "center",
    alignItems: "center",
    justifyContent: "center",
    marginBottom: 14,
  },
  dialogTitle: { fontSize: 16, fontWeight: "700", textAlign: "center", marginBottom: 8, color: "#212529" },
  dialogText: { color: "#6c757d", textAlign: "center", lineHeight: 19.5 },
  dialogActions: { flexDirection: "row", gap: 12, marginTop: 22 },
  dialogBtn: { flex: 1, height: 48, borderRadius: 14, alignItems: "center", justifyContent: "center" },
  dialogCancel: { borderWidth: 1, borderColor: "#dee2e6", backgroundColor: "#fff" },
  dialogDelete: { backgroundColor: "#ff4d6d" },
});
