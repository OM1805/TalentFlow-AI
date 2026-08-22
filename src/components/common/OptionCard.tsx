import { Link, type LinkProps } from "@tanstack/react-router";
import { ArrowRight, type LucideIcon } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

export function OptionCard({
  icon: Icon,
  title,
  description,
  meta,
  to,
  cta = "Start",
}: {
  icon: LucideIcon;
  title: string;
  description: string;
  meta: string[];
  to: NonNullable<LinkProps["to"]>;
  cta?: string;
}) {

  return (
    <Card className="lift-hover flex h-full flex-col">
      <CardHeader>
        <span className="mb-3 flex size-11 items-center justify-center rounded-xl bg-primary/10 text-primary">
          <Icon className="size-5.5" />
        </span>
        <CardTitle>{title}</CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent className="mt-auto space-y-4">
        <div className="flex flex-wrap gap-1.5">
          {meta.map((m) => (
            <Badge key={m} variant="secondary" className="font-normal">
              {m}
            </Badge>
          ))}
        </div>
        <Button asChild className="w-full">
          <Link to={to}>
            {cta}
            <ArrowRight className="size-4" />
          </Link>
        </Button>
      </CardContent>
    </Card>
  );
}
