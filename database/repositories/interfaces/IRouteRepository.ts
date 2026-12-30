import { RouteListItem, RouteFilters, RouteDetails, NewRouteInput, CreatedRoute, GradeOption } from '../../../types/route';

export interface IRouteRepository {
	getRoutes(filters?: RouteFilters, signal?: AbortSignal): Promise<RouteListItem[]>;
    getRouteDetails(routeId: string, signal?: AbortSignal): Promise<RouteDetails | null>;
    searchRoutes(query: string, signal?: AbortSignal): Promise<RouteListItem[]>;
    getRoutesBySector(sectorId: number | null, signal?: AbortSignal): Promise<RouteListItem[]>;
    // Dodanie drogi przez użytkownika (na telefonie także offline - wysyłka w tle)
    createRoute(input: NewRouteInput, userId: number): Promise<CreatedRoute>;
    // Wyceny do wyboru przy dodawaniu drogi (skala francuska z odpowiednikiem Kurtyki), od najłatwiejszej
    getGrades(signal?: AbortSignal): Promise<GradeOption[]>;
}
