export interface User {
    userId: string;
    username: string;
    email: string;
    firstName: string;
    lastName: string;
    // Konto deweloperskie: narzędzia urządzenia (dane na żywo, nagrywanie, eksport)
    isDeveloper?: boolean;
}

export interface LoginResponse extends User {
	// Brak w wersji webowej: serwer ustawia wtedy ciasteczko HttpOnly
	refreshToken?: string;
	accessToken: string;
}

export interface SearchUser {
    id: number;
    username: string;
    firstName: string;
    lastName: string;
    isFollowing: boolean;
}
// Profil innej osoby (GET /users/:id) - dane publiczne, bez e-maila
export interface UserProfile {
    id: number;
    username: string;
    firstName: string;
    lastName: string;
    followersCount: number;
    followingCount: number;
    isFollowing: boolean;
    isMe: boolean;
}
