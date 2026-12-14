"use client";

import { useEffect } from "react";

/** Sets document.title to "Page, Project, GeeksJA Hub" after client data loads. */
export function PageTitle({ title }: { title: string }) {
  useEffect(() => {
    document.title = title.endsWith(", GeeksJA Hub") ? title : `${title}, GeeksJA Hub`;
  }, [title]);
  return null;
}
