import { Avatar, AvatarFallback } from "@/components/ui/avatar";

export function PersonAvatar({ name }: { readonly name: string }) {
  const initials = name
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => word.charAt(0).toUpperCase())
    .join("");
  return (
    <Avatar size="sm" title={name}>
      <AvatarFallback className="text-[0.65rem] font-medium">
        {initials}
      </AvatarFallback>
    </Avatar>
  );
}
