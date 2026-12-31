import { NetworkError } from "../../../lib/api/errors";
import api from "../../../lib/api/client";
import { IRouteRepository } from "../interfaces/IRouteRepository";
import { RouteListItem, RouteFilters, RouteDetails, NewRouteInput, CreatedRoute, GradeOption } from '../../../types/route';
import { ApiRequestError } from "./APIAscentRepository";


export class ApiRouteRepository implements IRouteRepository {

    async getRoutes(filters?: RouteFilters, signal?: AbortSignal): Promise<RouteListItem[]> {
        try {
            const response = await api.get<RouteListItem[]>('/routes', {
                params: filters,
                signal
            });
            return response.data;
        } catch (error: any) {
            throw new Error("Wystąpił błąd podczas pobierania dróg.");
        }
    }

    async getRouteDetails(routeId: string, signal?: AbortSignal): Promise<RouteDetails | null> {
        try {
            const response = await api.get<RouteDetails>(`/routes/${routeId}`, { signal });
            return response.data;
        } catch (error: any) {
            throw new Error("Wystąpił błąd podczas pobierania szczegółów drogi.");
        }
    }

    async searchRoutes(query: string, signal?: AbortSignal): Promise<RouteListItem[]> {
        try {
            const response = await api.get<{routes: RouteListItem[]}>('/routes/search', {
                params: { query },
                signal
            });
			
            return response.data.routes;
        } catch (error: any) {
            throw new Error("Wystąpił błąd podczas wyszukiwania dróg.");
        }
    }

    async getRoutesBySector(sectorId: number | null, signal?: AbortSignal): Promise<RouteListItem[]> {
        try {
            const response = await api.get<RouteListItem[]>(`/routes`, {
                params: {id_sektoru: sectorId},
                signal
            });
            return response.data;
        } catch (error: any) {
            throw new Error("Wystąpił błąd podczas pobierania dróg dla sektora.");
        }
    }


    async createRoute(input: NewRouteInput, _userId: number): Promise<CreatedRoute> {
        try {
            const response = await api.post<{ route: CreatedRoute & { id_skaly: number } }>(`/routes`, input);
            return response.data.route;
        } catch (error: any) {
            if (error.response) {
                throw new ApiRequestError(error.response.data?.message || "Nie udało się dodać drogi.", error.response.status);
            }
            throw new NetworkError();
        }
    }

    async getGrades(signal?: AbortSignal): Promise<GradeOption[]> {
        const response = await api.get<{ rope: GradeOption[] }>(`/dictionaries/grades`, { signal });
        return response.data.rope;
    }
}
