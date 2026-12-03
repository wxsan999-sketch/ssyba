interface ProjectConfig {
  url: string
  key: string
}

export function requestUsernameSession(config: ProjectConfig, username: string, password: string):
  Promise<{ access_token: string; refresh_token: string }>
export function usernameConflict(config: ProjectConfig, username: string, error: { code?: string; status?: number }): Promise<boolean>
