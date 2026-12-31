import {
    StyleSheet,
    Alert,
    KeyboardAvoidingView,
    Platform,
    ScrollView,
} from "react-native";
import { Link, useRouter } from "expo-router";
import { openInbox } from "react-native-email-link";

import { useState } from "react";

import ThemedText from "../../components/ThemedText";
import ThemedView from "../../components/ThemedView";
import ThemedTextInput from "../../components/ThemedTextInput";
import ThemedButton from "../../components/ThemedButton";
import Spacer from "../../components/Spacer";
import { useSnackbar } from "../../contexts/SnackbarContext";


import { useNetwork } from "../../contexts/NetworkContext";

import { validateEmail } from "../../lib/utils/vadidateEmail";

const resetPassword = () => {
    const [email, setEmail] = useState("");
    const [emailError, setEmailError] = useState("");

    const { isConnected } = useNetwork();

	const { showSnackbar } = useSnackbar();

    const router = useRouter();

    const handleEmailBlur = () => {
        if (email && !validateEmail(email.trim())) {
            setEmailError("Podaj poprawny adres e-mail!");
        } else if (email) {
            setEmailError("");
        }
    };

    const API_URL = process.env.EXPO_PUBLIC_API_URL;

    const handleSubmit = async () => {
        if (!isConnected) {
            Alert.alert(
                "Brak internetu",
                "Jesteś offline. Sprawdź połączenie z internetem.",
                [{ text: "OK" }],
            );
            return;
        }

        const trimmedEmail = email.trim();

        trimmedEmail ? setEmailError("") : setEmailError("Podaj adres e-mail!");

        if (trimmedEmail && !validateEmail(trimmedEmail)) {
            setEmailError("Podaj poprawny adres e-mail!");
        }

        if (
            emailError ||
            !trimmedEmail ||
            (trimmedEmail && !validateEmail(trimmedEmail))
        ) {
            return;
        }

        try {
            const response = await fetch(`${API_URL}/auth/reset-password`, {
                method: "POST",
                headers: {
                    Accept: "application/json",
                    "Content-Type": "application/json",
                },
                body: JSON.stringify({
                    email: trimmedEmail,
                }),
            });
            if (response.status === 400) {
                setEmailError("Podaj poprawny adres e-mail!");
            }
            if (response.status === 200) {
				if(Platform.OS === "web"){
					showSnackbar({
						message: "Sprawdź swoją skrzynkę pocztową. Jeśli dla tego adresu e-mail istnieje konto, wysłaliśmy link do zresetowania hasła. Na wszelki wypadek sprawdź folder ze spamem.",
						type: "success",
					});
					router.replace("/(auth)/login");
				} else {
                	Alert.alert(
                	    "Sprawdź swoją skrzynkę pocztową",
                	    "Jeśli dla tego adresu e-mail istnieje konto, wysłaliśmy link do zresetowania hasła. Na wszelki wypadek sprawdź folder ze spamem.",
                	    [
                	        {
                	            text: "Powrót do strony logowania",
                	            style: "cancel",
                	            onPress: () => router.replace("/(auth)/login"),
                	        },
                	        {
                	            text: "Otwórz pocztę",
                	            onPress: async () => {
                	                try {
                	                    await openInbox();
                	                    router.replace("/(auth)/login");
                	                } catch (error) {
                	                    console.error(
                	                        "Nie udało się otworzyć aplikacji email",
                	                        error,
                	                    );
                	                    router.replace("/(auth)/login");
                	                }
                	            },
                	        },
                	    ],
                	);			
				}
            }
        } catch (e) {
            console.log(e);
        }
    };

    return (
        <ThemedView style={styles.container} safe>
            <Spacer height={80} />
            <ThemedText title={true} style={styles.title}>
                Reset hasła
            </ThemedText>
            <ThemedText title={true} style={styles.infoText}>
                Podaj adres e-mail, a wyślemy Ci link do ustawienia nowego hasła.
            </ThemedText>
            <Spacer />
            <ThemedTextInput
                label="E-mail"
                keyboardType="email-address"
                autoCapitalize="none"
                onChangeText={(text) => {
                    setEmail(text);
                    if (emailError) setEmailError("");
                }}
                onBlur={handleEmailBlur}
                value={email}
                error={emailError}
                textContentType="emailAddress"
                autoComplete="email"
            />
            <ThemedButton onPress={handleSubmit} style={{ width: "100%" }}>
                <ThemedText style={{ textAlign: "center" }}>Wyślij link</ThemedText>
            </ThemedButton>
        </ThemedView>
    );
};

export default resetPassword;

const styles = StyleSheet.create({
    container: {
        flex: 1,
        flexGrow: 1,
        alignItems: "center",
        paddingHorizontal: 30,

    },
    title: {
        textAlign: "center",
        fontSize: 28,
        fontWeight: "bold",
        marginBottom: 30,
    },
    content: {
        flexGrow: 1,
        justifyContent: "center",
        paddingHorizontal: 30,
    },
    infoText: {
        textAlign: "center",
    },
});
