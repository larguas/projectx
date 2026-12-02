import { useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { setRouterNavigate } from "../lib/nav";

/** Enregistre la fonction de navigation pour les appels hors-React (barre système). */
export function NavBridge() {
  const navigate = useNavigate();
  useEffect(() => {
    setRouterNavigate((to) => navigate(to));
    return () => setRouterNavigate(null);
  }, [navigate]);
  return null;
}
