import { anonClient, rpc } from "../lib/supabase";
import { deviceId, store } from "../lib/device";
import type { CaptainState, Fail, Joined, LoginStatus, Submitted } from "../lib/types";
import type { Person } from "../lib/vnSearch";

const TOKEN = "yep-song-token", DEVICE = "yep-song-device";
export const client = anonClient();

export const session = {
  token: () => store.get(TOKEN),
  remember: (token: string) => store.set(TOKEN, token),
  forgetToken: () => store.remove(TOKEN),
  device: () => deviceId(DEVICE),
  /** The game is over: nothing about it stays on the phone. */
  clear: () => { store.remove(TOKEN); store.remove(DEVICE); },
};

export const getLoginStatus = (token: string) => rpc<LoginStatus | Fail>(client, "get_login_status", { p_token: token });
export const joinTable = (token: string, device: string) => rpc<Joined | Fail>(client, "join_table", { p_token: token, p_device: device });
export const getState = (token: string, device: string, signal: AbortSignal) =>
  rpc<CaptainState | Fail>(client, "get_captain_state", { p_token: token, p_device: device }, signal);
export const getDirectory = (token: string, device: string) => rpc<Person[]>(client, "get_directory", { p_token: token, p_device: device });
export const submitAnswer = (token: string, device: string, employee: string) =>
  rpc<Submitted | Fail>(client, "submit_answer", { p_token: token, p_device: device, p_employee: employee });
