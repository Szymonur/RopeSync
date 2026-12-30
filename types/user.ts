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
	refreshToken: string;
	accessToken: string;
}

export interface SearchUser {
    id: number;
    username: string;
    firstName: string;
    lastName: string;
    isFollowing: boolean;
}