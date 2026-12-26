import { Redirect } from "expo-router";
import { landing } from "../navigation/access";
import { useSession } from "../session";

export default function Index() {
  const { session, bootstrap } = useSession();
  return session && <Redirect href={landing(session, bootstrap?.contexts)} />;
}
