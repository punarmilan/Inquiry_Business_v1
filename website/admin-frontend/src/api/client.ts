import axios from 'axios';

type RefreshResponse = {
  accessToken: string;
  refreshToken: string;
};

const resolveApiBaseUrl = () => {
  if (typeof window !== 'undefined' && window.location.hostname === 'admin.staging.inquiry.business') {
    return 'https://webapi.staging.inquiry.business';
  }
  return import.meta.env.VITE_API_BASE_URL;
};

const apiBaseUrl = resolveApiBaseUrl();
const client = axios.create({ baseURL: apiBaseUrl });

let accessToken: string | null = null;
let refreshInFlight: Promise<RefreshResponse> | null = null;
export const setAccessToken = (token: string | null) => {
  accessToken = token;
};

const refreshAccessToken = async (refreshToken: string): Promise<RefreshResponse> => {
  if (!refreshInFlight) {
    refreshInFlight = axios
      .post<{ success: true } & RefreshResponse>(`${apiBaseUrl}/auth/refresh`, {
        refreshToken,
      }, { timeout: 15000 })
      .then(({ data }) => {
        setAccessToken(data.accessToken);
        localStorage.setItem('admin_refresh_token', data.refreshToken);
        return data;
      })
      .finally(() => {
        refreshInFlight = null;
      });
  }
  return refreshInFlight;
};

client.interceptors.request.use((config) => {
  if (!config.timeout) config.timeout = ['get', 'head'].includes(config.method || 'get') ? 15000 : 90000;
  if (accessToken) {
    config.headers.Authorization = `Bearer ${accessToken}`;
  }
  return config;
});

client.interceptors.response.use(
  (res) => res,
  async (error) => {
    const original = error.config;
    if (error.response?.status === 401 && !original._retry) {
      original._retry = true;
      const refreshToken = localStorage.getItem('admin_refresh_token');
      if (refreshToken) {
        try {
          const data = await refreshAccessToken(refreshToken);
          original.headers = original.headers ?? {};
          original.headers.Authorization = `Bearer ${data.accessToken}`;
          return client(original);
        } catch {
          localStorage.removeItem('admin_refresh_token');
          window.location.href = '/login';
        }
      } else {
        window.location.href = '/login';
      }
    }
    return Promise.reject(error);
  }
);

export default client;
