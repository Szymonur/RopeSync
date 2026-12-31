import { StyleSheet, Alert, Platform } from "react-native";
import { Link } from "expo-router";
import { Colors } from "../../constants/Colors";

import ThemedButton from "../../components/ThemedButton";
import ThemedView from "../../components/ThemedView";
import ThemedText from "../../components/ThemedText";
import ThemedTextInput from "../../components/ThemedTextInput";
import Spacer from "../../components/Spacer";

import { useRepositories } from "../../contexts/RepositoryContext";

import { useAuth } from "../../contexts/AuthContext";
import { useNetwork } from "../../contexts/NetworkContext";
import { useSnackbar } from "../../contexts/SnackbarContext";

import { useState } from "react";
import { OFFLINE_TOKEN, OFFLINE_USER_ID, matchesOfflineAccount } from "../../lib/utils/offlineAccount";
import { WEB_COOKIE_SESSION } from "../../lib/utils/authStorage";

const Login = () => {
    const { login: authContextLogin } = useAuth();
    const { isConnected } = useNetwork();
	const { userRepository } = useRepositories();
	
	const { showSnackbar } = useSnackbar();

    const [userLogin, setUserLogin] = useState("");
    const [userPassword, setUserPassword] = useState("");

    const [errorLogin, setErrorLogin] = useState("");
    const [errorPassword, setErrorPassword] = useState("");

    const handleSubmit = async () => {
        // Konto testowe offline (z .env) - bez sieci i bez backendu
        if (matchesOfflineAccount(userLogin, userPassword.trim())) {
            // Konto testowe służy do pracy z urządzeniem - zawsze w trybie deweloperskim
            await authContextLogin(OFFLINE_TOKEN, OFFLINE_TOKEN, OFFLINE_USER_ID, true);
            return;
        }

        if (!isConnected) {
			showSnackbar({
                message: "Brak połączenia z internetem. Sprawdź połączenie i spróbuj ponownie.",
                type: "warn",
            });
            return;
        }

        const trimmedLogin = userLogin.trim();
        const trimmedPassword = userPassword.trim();

        trimmedLogin ? setErrorLogin("") : setErrorLogin("Podaj login!");
        trimmedPassword ? setErrorPassword("") : setErrorPassword("Podaj hasło!");

        if (!trimmedLogin || !trimmedPassword) {
            return;
        }

        try {
            const result = await userRepository.login(trimmedLogin, trimmedPassword);
			// Wersja webowa nie dostaje refresh tokenu w treści - serwer ustawia ciasteczko HttpOnly
			const refreshToken = result.refreshToken ?? (Platform.OS === "web" ? WEB_COOKIE_SESSION : undefined);
			if (result.accessToken && refreshToken && result.userId) {
                await authContextLogin(result.accessToken, refreshToken, result.userId, result.isDeveloper === true);
			} else {
				showSnackbar({
                	message: "Błędne dane logowania!",
                	type: "error",
            	});
				setErrorLogin("Błędne dane logowania");
				setErrorPassword("Błędne dane logowania");	
			}

        } catch (error) {
			showSnackbar({
                message: "Błędne dane logowania!",
                type: "error",
            });
			setErrorLogin("Błędne dane logowania");
			setErrorPassword("Błędne dane logowania");	
        }
    };
    return (
        <ThemedView style={styles.container} safe>
            <ThemedText title={true} style={styles.title}>
                Logowanie
            </ThemedText>

            <ThemedTextInput
                autoFocus
                label="Login lub e-mail"
                autoCapitalize="none"
                onChangeText={setUserLogin}
                value={userLogin}
                error={errorLogin ? errorLogin : ""}
                keyboardType="email-address"
                textContentType={"username"}
                autoComplete="username"
            ></ThemedTextInput>
            <ThemedTextInput
                label="Hasło"
                onChangeText={setUserPassword}
                autoCapitalize="none"
                isPassword={true}
                value={userPassword}
                error={errorPassword ? errorPassword : ""}
                textContentType="password"
                autoComplete="password"
            ></ThemedTextInput>

            <ThemedButton onPress={handleSubmit} style={{ width: "100%" }}>
                <ThemedText style={{ textAlign: "center" }}>Zaloguj się</ThemedText>
            </ThemedButton>
            <Spacer height={100} />

            <Link href="/register">
                <ThemedText style={{ textAlign: "center" }}>
                    Nie masz konta? Zarejestruj się
                </ThemedText>
            </Link>
            <Spacer />
            <Link href="/reset-password">
                <ThemedText style={{ textAlign: "center" }}>
                    Nie pamiętasz hasła?
                </ThemedText>
            </Link>
        </ThemedView>
    );
};

export default Login;

const styles = StyleSheet.create({
    container: {
        flex: 1,
        flexGrow: 1,
        justifyContent: "center",
        alignItems: "center",
        paddingHorizontal: 30,
    },
    title: {
        textAlign: "center",
        fontSize: 28,
        fontWeight: "bold",
        marginBottom: 30,
    },
});
