import { Stack } from "expo-router";
import { useTheme } from "../../contexts/ThemeContext";
import { Colors } from "../../constants/Colors";

const DashboardLayout = () => {
    const { colorScheme } = useTheme();
    const theme = Colors[colorScheme];

    return (
        <Stack
            screenOptions={{
                headerStyle: {
                    backgroundColor: theme.navBackground,
                },
                headerTintColor: theme.title,
                headerTitleStyle: {
                    fontWeight: "bold",
                },
                headerShadowVisible: false,
            }}
        >
            {/* Główne zakładki  */}
            <Stack.Screen name="(tabs)" options={{ headerShown: false }} />

            {/* Pozostałe zakładki  */}
            <Stack.Screen
                name="settings"
                options={{
                    title: "Ustawienia",
                    headerShown: true,
                }}
            />
            <Stack.Screen
                name="notifications"
                options={{
                    title: "Powiadomienia",
                    headerShown: true,
                }}
            />
            <Stack.Screen
                name="ascent/[id]"
                options={{
                    title: "Szczegóły przejścia",
                    headerShown: true,
                }}
            />
            <Stack.Screen
                name="region/[id]"
                options={{
                    title: "Sektory",
                    headerShown: true,
                }}
            />
            <Stack.Screen
                name="sector/[id]"
                options={{
                    title: "Drogi",
                    headerShown: true,
                }}
            />
            <Stack.Screen
                name="user/[id]"
                options={{
                    title: "Profil",
                    headerShown: true,
                }}
            />
            <Stack.Screen
                name="route/[id]"
                options={{
                    title: "Szczegóły drogi",
                    headerShown: true,
                }}
            />
        </Stack>
    );
};

export default DashboardLayout;
