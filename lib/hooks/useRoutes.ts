import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRepositories } from "../../contexts/RepositoryContext";
import { NewRouteInput, RouteFilters } from "../../types/route";
import { useAuth } from "../../contexts/AuthContext";

export const useRoutes = (filters?: RouteFilters, options?: { enabled?: boolean }) => {
    const { routeRepository } = useRepositories();

    return useQuery({
        queryKey: ['routes', filters],
        queryFn: ({ signal }) => routeRepository.getRoutes(filters, signal),
        placeholderData: (previousData) => previousData,
        staleTime: 1000 * 60 * 5, // 5 minut
        ...options,
    });
};

export const useRoutesBySector = (sectorId: number | null, options?: { enabled?: boolean }) => {
    const { routeRepository } = useRepositories();

    return useQuery({
        queryKey: ['routes', 'sector', sectorId],
        queryFn: ({ signal }) => routeRepository.getRoutesBySector(sectorId, signal),
        enabled: !!sectorId && (options?.enabled !== false),
        ...options,
    });
};

export const useRouteDetails = (routeId: string, options?: { enabled?: boolean }) => {
    const { routeRepository } = useRepositories();

    return useQuery({
        queryKey: ['route', routeId],
        queryFn: ({ signal }) => routeRepository.getRouteDetails(routeId, signal),
        enabled: !!routeId && routeId !== "" && (options?.enabled !== false),
        ...options,
    });
};

export const useSearchRoutes = (query: string, options?: { enabled?: boolean }) => {
    const { routeRepository } = useRepositories();

    return useQuery({
        queryKey: ['routes', 'search', query],
        queryFn: ({ signal }) => routeRepository.searchRoutes(query, signal),
        enabled: query.length > 0 && (options?.enabled !== false),
        ...options,
    });
};

// Wyceny do wyboru przy dodawaniu drogi (skala francuska + Kurtyka)
export const useGrades = (options?: { enabled?: boolean }) => {
    const { routeRepository } = useRepositories();
    return useQuery({
        queryKey: ["route-grades"],
        queryFn: ({ signal }) => routeRepository.getGrades(signal),
        staleTime: 1000 * 60 * 60,
        enabled: options?.enabled ?? true,
    });
};

export const useCreateRoute = () => {
    const { routeRepository } = useRepositories();
    const { currentUserId } = useAuth();
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: (input: NewRouteInput) => routeRepository.createRoute(input, Number(currentUserId)),
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: ["routes"] });
            queryClient.invalidateQueries({ queryKey: ["route"] });
        },
    });
};
