import {
    StyleSheet,
    Alert,
    KeyboardAvoidingView,
    Platform,
    ScrollView,
} from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { reportBackgroundError } from "../../lib/api/errors";
import { useState } from "react";

import ThemedView from "../../components/ThemedView";
import ThemedText from "../../components/ThemedText";
import ThemedButton from "../../components/ThemedButton";
import ThemedTextInput from "../../components/ThemedTextInput";
import Spacer from "../../components/Spacer";
import { FontAwesome6 } from "@expo/vector-icons";
import { Colors } from "../../constants/Colors";

import { useSnackbar } from "../../contexts/SnackbarContext";


const ChooseNewPassword = () => {
    const { token } = useLocalSearchParams<{ token: string }>();
    const router = useRouter();
	const { showSnackbar } = useSnackbar();

    const [password, setPassword] = useState("");
    const [passwordRepeat, setPasswordRepeat] = useState("");
    const [passwordError, setPasswordError] = useState("");
    const [passwordRepeatError, setPasswordRepeatError] = useState("");

    const passwordRequirements = [
        { label: "co najmniej 8 znaków", check: (p: string) => p.length >= 8 },
        { label: "mała litera", check: (p: string) => /[a-z]/.test(p) },
        { label: "wielka litera", check: (p: string) => /[A-Z]/.test(p) },
        { label: "cyfra", check: (p: string) => /[0-9]/.test(p) },
        {
            label: "znak specjalny",
            check: (p: string) => /[!@#$%^&*(),.?":{}|<>]/.test(p),
        },
    ];

    const API_URL = process.env.EXPO_PUBLIC_API_URL;

    const handleSubmit = async () => {
        const trimmedPassword = password.trim();
        const trimmedPasswordRepeat = passwordRepeat.trim();

        const isPasswordValid = passwordRequirements.every((req) =>
            req.check(trimmedPassword),
        );
        const ifPasswordRepeatCorreclty = trimmedPassword === trimmedPasswordRepeat;

        if (!isPasswordValid) {
            setPasswordError("Hasło nie spełnia wymagań!");
        } else {
            setPasswordError("");
        }

        if (!ifPasswordRepeatCorreclty) {
            setPasswordRepeatError("Hasła nie są takie same!");
        } else {
            setPasswordRepeatError("");
        }

        if (!isPasswordValid || !ifPasswordRepeatCorreclty || !token) {
            if (!token) Alert.alert("Błąd", "Link do resetu hasła jest nieprawidłowy albo niepełny.");
            return;
        }

        try {
            const response = await fetch(`${API_URL}/auth/reset-password/confirm`, {
                method: "POST",
                headers: {
                    Accept: "application/json",
                    "Content-Type": "application/json",
                },	
                body: JSON.stringify({
                    token,
                    newPassword: trimmedPassword,
                }),
            });

            if (response.status === 200) {
				showSnackbar({
					message: "Twoje hasło zostało pomyślnie zresetowane.",
					type: "success",
				});
				router.replace({
					pathname: "/(auth)/login",
					params: {},
				});
            } else {
                const data = await response.json();
				showSnackbar({
					message: `Błąd podczas resetu hasła. ${data.message}`,
					type: "error",
				});
            }
        } catch (error) {
            reportBackgroundError("Nowe hasło", error);
			showSnackbar({
				message: "Błąd serwera, spróbuj ponownie za chwilę",
				type: "error",
			});
        }
    };

    return (
        <ThemedView style={{ flex: 1 }} safe>
            <KeyboardAvoidingView
                behavior={Platform.OS === "ios" ? "padding" : "height"}
            >
                <ScrollView
                    contentContainerStyle={styles.scrollContent}
                    showsVerticalScrollIndicator={false}
                    keyboardShouldPersistTaps="handled"
                >
                    <Spacer height={40} />

                    <ThemedText title={true} style={styles.title}>
                        Nowe hasło
                    </ThemedText>

                    <ThemedText style={styles.infoText}>
                        Wpisz nowe hasło poniżej.
                    </ThemedText>

                    <Spacer height={20} />

                    <ThemedTextInput
                        label="Nowe hasło"
                        autoCapitalize="none"
                        isPassword={true}
                        onChangeText={(text) => {
                            setPassword(text);
                            if (passwordError) setPasswordError("");
                        }}
                        value={password}
                        error={passwordError}
                        textContentType="newPassword"
                        autoComplete="password-new"
                    />

                    <ThemedView style={styles.requirementsContainer}>
                        {passwordRequirements.map((req, index) => {
                            const isMet = req.check(password);
                            return (
                                <ThemedText
                                    key={index}
                                    style={[
                                        styles.requirementText,
                                        {
                                            color: isMet
                                                ? Colors.success
                                                : Colors.error,
                                        },
                                    ]}
                                >
                                    {isMet ? (
                                        <FontAwesome6 size={10} name="check" />
                                    ) : (
                                        <FontAwesome6
                                            size={10}
                                            name="circle-exclamation"
                                        />
                                    )}{" "}
                                    {req.label}
                                </ThemedText>
                            );
                        })}
                    </ThemedView>

                    <ThemedTextInput
                        label="Powtórz nowe hasło"
                        autoCapitalize="none"
                        isPassword={true}
                        onChangeText={(text) => {
                            setPasswordRepeat(text);
                            if (passwordRepeatError) setPasswordRepeatError("");
                        }}
                        value={passwordRepeat}
                        error={passwordRepeatError}
                        textContentType="newPassword"
                        autoComplete="password-new"
                    />

                    <Spacer height={20} />

                    <ThemedButton onPress={handleSubmit}>
                        <ThemedText style={styles.buttonText}>
                            Ustaw nowe hasło
                        </ThemedText>
                    </ThemedButton>

                    <Spacer height={40} />
                </ScrollView>
            </KeyboardAvoidingView>
        </ThemedView>
    );
};

export default ChooseNewPassword;

const styles = StyleSheet.create({
    scrollContent: {
        justifyContent: "center",
        paddingHorizontal: 30,
    },
    title: {
        textAlign: "center",
        fontSize: 28,
        fontWeight: "bold",
        marginBottom: 10,
    },
    infoText: {
        textAlign: "center",
        opacity: 0.7,
        marginBottom: 20,
    },
    buttonText: {
        textAlign: "center",
    },
    requirementsContainer: {
        marginBottom: 10,
        paddingLeft: 10,
    },
    requirementText: {
        fontSize: 12,
        marginBottom: 2,
    },
});
