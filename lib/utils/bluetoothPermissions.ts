import { Platform, PermissionsAndroid} from "react-native";

/**
 * Request runtime permission.
 * @returns {boolean}
 */
export const requestAndroid31Permissions = async () => {
    const bluetoothScanPermission = await PermissionsAndroid.request(
        PermissionsAndroid.PERMISSIONS.BLUETOOTH_SCAN,
        {
            title: "Wyszukiwanie urządzeń Bluetooth",
            message: "RopeSync potrzebuje dostępu do Bluetooth, żeby znaleźć urządzenie pomiarowe.",
            buttonPositive: "OK",
        }
    );
    const bluetoothConnectPermission = await PermissionsAndroid.request(
        PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT,
        {
            title: "Połączenie Bluetooth",
            message: "RopeSync potrzebuje dostępu do Bluetooth, żeby połączyć się z urządzeniem pomiarowym.",
            buttonPositive: "OK",
        }
    );
    const fineLocationPermission = await PermissionsAndroid.request(
        PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION,
        {
            title: "Lokalizacja",
            message: "Android wymaga zgody na lokalizację do wyszukiwania urządzeń Bluetooth. RopeSync nie zapisuje Twojej lokalizacji.",
            buttonPositive: "OK",
        }
    );

    return (
        bluetoothScanPermission === "granted" &&
        bluetoothConnectPermission === "granted" &&
        fineLocationPermission === "granted"
    );
};

const requestPermissions = async () => {
    if (Platform.OS === "android") {
        if ((Platform.Version ?? -1) < 31) {
            const granted = await PermissionsAndroid.request(
                PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION,
                {
                    title: "Lokalizacja",
                    message: "Android wymaga zgody na lokalizację do wyszukiwania urządzeń Bluetooth. RopeSync nie zapisuje Twojej lokalizacji.",
                    buttonPositive: "OK",
                }
            );
            return granted === PermissionsAndroid.RESULTS.GRANTED;
        } else {
            const isAndroid31PermissionsGranted =
                await requestAndroid31Permissions();

            return isAndroid31PermissionsGranted;
        }
    } else {
        return true;
    }
};
