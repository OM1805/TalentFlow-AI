import { createFileRoute } from "@tanstack/react-router";
import { FileText, ListChecks, Video } from "lucide-react";
import { toast } from "sonner";

import { PageHeading, PageShell } from "@/components/layout/PageShell";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Textarea } from "@/components/ui/textarea";
import { careerFields, mockProfile } from "@/lib/mock-data";

export const Route = createFileRoute("/profile")({
  head: () => ({
    meta: [
      { title: "Your profile — ProofRead.career" },
      {
        name: "description",
        content: "Manage your name, career field, target role and experience level.",
      },
      { property: "og:title", content: "Your profile — ProofRead.career" },
      {
        property: "og:description",
        content: "Keep your career details current so feedback matches your field.",
      },
    ],
  }),
  component: ProfilePage,
});

const stats = [
  { icon: FileText, label: "Resumes analyzed", value: "3" },
  { icon: ListChecks, label: "Practice sessions", value: "5" },
  { icon: Video, label: "Video attempts", value: "1" },
];

function ProfilePage() {
  return (
    <PageShell>
      <PageHeading
        eyebrow="Account"
        title="Your profile"
        description="These details are used to tailor resume checks and interview questions to your field."
      />

      <div className="grid gap-6 lg:grid-cols-[1fr_1.6fr]">
        <div className="space-y-6">
          <Card>
            <CardContent className="flex flex-col items-center gap-4 pt-6 text-center">
              <Avatar className="size-20">
                <AvatarFallback className="bg-primary/10 text-lg font-semibold text-primary">
                  PS
                </AvatarFallback>
              </Avatar>
              <div>
                <p className="font-display text-lg font-semibold">{mockProfile.name}</p>
                <p className="text-sm text-muted-foreground">{mockProfile.role}</p>
              </div>
              <Button variant="outline" size="sm" onClick={() => toast.info("Photo upload comes later.")}>
                Change photo
              </Button>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Activity</CardTitle>
              <CardDescription>Mock counters until the backend is wired up.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {stats.map((stat) => (
                <div key={stat.label} className="flex items-center gap-3">
                  <span className="flex size-9 items-center justify-center rounded-lg bg-secondary text-secondary-foreground">
                    <stat.icon className="size-4" />
                  </span>
                  <div className="flex-1">
                    <p className="text-sm font-medium">{stat.label}</p>
                  </div>
                  <span className="font-display text-lg font-semibold">{stat.value}</span>
                </div>
              ))}
            </CardContent>
          </Card>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>Personal details</CardTitle>
            <CardDescription>Nothing here is mandatory except your name and email.</CardDescription>
          </CardHeader>
          <CardContent>
            <form
              className="space-y-5"
              onSubmit={(event) => {
                event.preventDefault();
                toast.success("Saved locally — no backend connected yet.");
              }}
            >
              <div className="grid gap-5 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="name">Full name</Label>
                  <Input id="name" defaultValue={mockProfile.name} />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="email">Email</Label>
                  <Input id="email" type="email" defaultValue={mockProfile.email} />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="field">Career field</Label>
                  <Select defaultValue={mockProfile.field}>
                    <SelectTrigger id="field">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {careerFields.map((item) => (
                        <SelectItem key={item} value={item}>
                          {item}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="role">Target role</Label>
                  <Input id="role" defaultValue={mockProfile.role} />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="experience">Years of experience</Label>
                  <Input id="experience" defaultValue={mockProfile.experience} />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="location">Location</Label>
                  <Input id="location" defaultValue={mockProfile.location} />
                </div>
              </div>
              <div className="space-y-2">
                <Label htmlFor="languages">Languages</Label>
                <Input id="languages" defaultValue={mockProfile.languages} />
              </div>
              <div className="space-y-2">
                <Label htmlFor="summary">Short summary</Label>
                <Textarea
                  id="summary"
                  rows={4}
                  placeholder="A couple of lines about the work you do and what you are looking for next."
                />
              </div>
              <Separator />
              <div className="flex flex-wrap gap-3">
                <Button type="submit">Save changes</Button>
                <Button type="reset" variant="outline">
                  Reset
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      </div>
    </PageShell>
  );
}
