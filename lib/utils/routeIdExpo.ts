import * as Crypto from "expo-crypto";
import { routeIdFor } from "./routeId";

const sha256 = (input: string) => Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, input);

export const routeIdForRock = (rockName: string, routeName: string) => routeIdFor(rockName, routeName, sha256);
