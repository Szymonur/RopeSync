import { useAuth } from "../../../contexts/AuthContext";
import DeveloperDeviceView from "../../../components/device/DeveloperDeviceView";
import UserDeviceView from "../../../components/device/UserDeviceView";

// Ekran urządzenia: konto deweloperskie (flaga czy_deweloper z backendu albo konto testowe offline)
// widzi pełne narzędzia - dane na żywo, nagrywanie, etykiety zdarzeń, eksport. Zwykły użytkownik
// widzi tylko połączenie, start/stop przejścia i synchronizację przejść z urządzenia.
const DeviceScreen = () => {
    const { isDeveloper } = useAuth();
    return isDeveloper ? <DeveloperDeviceView /> : <UserDeviceView />;
};

export default DeviceScreen;
