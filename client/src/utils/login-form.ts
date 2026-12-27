// Password managers can update the controls without dispatching input events.
// Read the submitted values once, and never trim or normalize the password.
export function loginFields(form: HTMLFormElement) {
  const values = new FormData(form);
  const username = values.get("username");
  const password = values.get("password");
  return {
    username: typeof username === "string" ? username.trim() : "",
    password: typeof password === "string" ? password : "",
  };
}
