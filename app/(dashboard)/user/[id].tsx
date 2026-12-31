import { useEffect } from "react";
import { ActivityIndicator, RefreshControl, StyleSheet, View } from "react-native";
import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";

import ThemedView from "../../../components/ThemedView";
import ThemedText from "../../../components/ThemedText";
import ThemedButton from "../../../components/ThemedButton";
import ThemedCard from "../../../components/ThemedCard";
import ThemedEmptyState from "../../../components/ThemedEmptyState";
import DelayedActivityIndicator from "../../../components/DelayedActivityIndicator";
import ProfileStats from "../../../components/ProfileStats";
import { Colors } from "../../../constants/Colors";
import { useTheme } from "../../../contexts/ThemeContext";
import { useAuth } from "../../../contexts/AuthContext";
import { useNetwork } from "../../../contexts/NetworkContext";
import { useSnackbar } from "../../../contexts/SnackbarContext";
import { useUserStats } from "../../../lib/hooks/useAscents";
import { useFollowUser, useUnfollowUser, useUserProfile } from "../../../lib/hooks/useUsers";
import { reportBackgroundError, userMessage } from "../../../lib/api/errors";

// Profil innej osoby: dane publiczne, obserwowanie i te same statystyki co w zakładce "Ty".
// Wejście: avatar albo nick w feedzie, wynik wyszukiwania osób. Dane tylko z serwera (wymaga sieci).
const UserProfileScreen = () => {
    const { id } = useLocalSearchParams<{ id: string }>();
    const userId = Number(id);
    const router = useRouter();
    const { colorScheme } = useTheme();
    const theme = Colors[colorScheme];
    const { currentUserId } = useAuth();
    const { isConnected } = useNetwork();
    const { showSnackbar } = useSnackbar();

    const isMe = String(userId) === String(currentUserId);
    const { data: profile, isLoading: profileLoading, error: profileError, refetch: refetchProfile } = useUserProfile(
        isMe ? 0 : userId,
    );
    const { data: stats, isLoading: statsLoading, refetch: refetchStats, isRefetching } = useUserStats(isMe ? 0 : userId);
    const follow = useFollowUser();
    const unfollow = useUnfollowUser();
    const busy = follow.isPending || unfollow.isPending;

    // Własny profil ma swoją zakładkę
    useEffect(() => {
        if (isMe) router.replace("/(dashboard)/(tabs)/profile");
    }, [isMe, router]);

    const toggleFollow = async () => {
        if (!profile || busy) return;
        try {
            if (profile.isFollowing) await unfollow.mutateAsync(profile.id);
            else await follow.mutateAsync(profile.id);
        } catch (error) {
            reportBackgroundError("Zmiana obserwacji", error);
            showSnackbar({ message: userMessage(error, "Nie udało się zmienić obserwacji."), type: "error" });
        }
    };

    const title = profile ? `${profile.firstName} ${profile.lastName}` : "Profil";

    if (isMe) return null;

    if (!isConnected && !profile) {
        return (
            <ThemedView style={styles.container}>
                <Stack.Screen options={{ title }} />
                <ThemedEmptyState
                    title="Brak połączenia"
                    description="Profil innej osoby wczytuje się z serwera. Połącz się z internetem i spróbuj ponownie."
                />
            </ThemedView>
        );
    }

    if (profileError && !profile) {
        return (
            <ThemedView style={styles.container}>
                <Stack.Screen options={{ title }} />
                <ThemedEmptyState
                    title="Nie udało się wczytać profilu"
                    description={userMessage(profileError, "Ten użytkownik nie istnieje albo profil jest niedostępny.")}
                    buttonLabel="Spróbuj ponownie"
                    onButtonPress={() => refetchProfile()}
                />
            </ThemedView>
        );
    }

    if (profileLoading || statsLoading || !profile || !stats) {
        return (
            <ThemedView style={styles.container}>
                <Stack.Screen options={{ title }} />
                <DelayedActivityIndicator isLoading size="large" color={theme.iconColourFocused} style={{ marginTop: 20 }} />
            </ThemedView>
        );
    }

    const header = (
        <ThemedCard style={styles.headerCard}>
            <View style={styles.headerRow}>
                <View style={[styles.avatar, { borderColor: theme.text }]}>
                    <Ionicons name="person-outline" size={30} color={theme.text} />
                </View>
                <View style={styles.headerText}>
                    <ThemedText style={styles.name}>{title}</ThemedText>
                    <ThemedText style={styles.username}>@{profile.username}</ThemedText>
                    <ThemedText style={styles.counts}>
                        {profile.followersCount} obserwujących · {profile.followingCount} obserwowanych
                    </ThemedText>
                </View>
            </View>
            <ThemedButton
                onPress={toggleFollow}
                disabled={busy || !isConnected}
                style={[
                    styles.followButton,
                    profile.isFollowing && { backgroundColor: theme.uiBackground, borderColor: theme.iconColour },
                    { opacity: !isConnected ? 0.5 : 1 },
                ]}
            >
                {busy ? (
                    <ActivityIndicator size={14} color={profile.isFollowing ? theme.text : "white"} />
                ) : (
                    <ThemedText style={{ textAlign: "center", color: profile.isFollowing ? theme.text : "white" }}>
                        {profile.isFollowing ? "Obserwujesz" : "Obserwuj"}
                    </ThemedText>
                )}
            </ThemedButton>
        </ThemedCard>
    );

    return (
        <ThemedView style={styles.container}>
            <Stack.Screen options={{ title }} />
            <ProfileStats
                stats={stats}
                isLoading={isRefetching}
                header={header}
                refreshControl={
                    <RefreshControl
                        refreshing={isRefetching}
                        onRefresh={() => Promise.all([refetchProfile(), refetchStats()])}
                        colors={[theme.iconColour]}
                        tintColor={theme.iconColour}
                    />
                }
            />
        </ThemedView>
    );
};

export default UserProfileScreen;

const styles = StyleSheet.create({
    container: { flex: 1, alignItems: "center" },
    headerCard: { width: "100%", marginBottom: 18 },
    headerRow: { flexDirection: "row", alignItems: "center", gap: 14 },
    avatar: {
        width: 60,
        height: 60,
        borderRadius: 30,
        borderWidth: 2,
        alignItems: "center",
        justifyContent: "center",
    },
    headerText: { flex: 1 },
    name: { fontSize: 18, fontWeight: "700" },
    username: { fontSize: 14, opacity: 0.8 },
    counts: { fontSize: 13, opacity: 0.75, marginTop: 4 },
    followButton: {
        borderWidth: 1,
        borderColor: "transparent",
        marginTop: 14,
        marginBottom: 0,
        paddingVertical: 10,
    },
});
