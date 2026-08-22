import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { AlertTriangle, Camera, Circle, Mic, Square, TriangleAlert, Video } from "lucide-react";
import { useState } from "react";

import { PageHeading, PageShell } from "@/components/layout/PageShell";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { mockVideoQuestions } from "@/lib/mock-data";

export const Route = createFileRoute("/interview/video")({
  head: () => ({
    meta: [
      { title: "Video interview practice — camera and mic check" },
      {
        name: "description",
        content:
          "Practise answering interview questions on camera with a recording state, mic status and on-screen prompts.",
      },
      { property: "og:title", content: "Video interview practice — ProofRead.career" },
      {
        property: "og:description",
        content: "Camera preview, microphone status and question prompts for spoken practice.",
      },
    ],
  }),
  component: VideoInterviewPage,
});

function VideoInterviewPage() {
  const navigate = useNavigate();
  const [recording, setRecording] = useState(false);
  const [index, setIndex] = useState(0);
  const isLast = index === mockVideoQuestions.length - 1;

  return (
    <PageShell>
      <PageHeading
        eyebrow="Practice mode 3 of 3"
        title="Video interview"
        description="Placeholder shell. No camera access, recording, speech-to-text or face detection is wired up yet."
      />

      <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
        <div className="space-y-6">
          <Card className="overflow-hidden">
            <div className="relative aspect-video bg-ink text-ink-foreground">
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-3">
                <Camera className="size-10 opacity-60" />
                <p className="text-sm opacity-70">Camera preview placeholder</p>
              </div>
              <div className="absolute left-4 top-4 flex items-center gap-2">
                <Badge
                  variant={recording ? "destructive" : "secondary"}
                  className="gap-1.5"
                >
                  <Circle className={recording ? "size-2.5 animate-pulse fill-current" : "size-2.5 fill-current"} />
                  {recording ? "Recording" : "Idle"}
                </Badge>
                <Badge variant="secondary" className="gap-1.5">
                  <Mic className="size-3.5" />
                  Microphone: ready
                </Badge>
              </div>
              <div className="absolute bottom-4 left-4 right-4">
                <p className="text-xs uppercase tracking-wider opacity-60">
                  Question {index + 1} of {mockVideoQuestions.length}
                </p>
                <p className="mt-1.5 text-base font-medium sm:text-lg">
                  {mockVideoQuestions[index]}
                </p>
              </div>
            </div>
            <CardContent className="flex flex-wrap items-center gap-3 pt-6">
              {recording ? (
                <Button variant="destructive" onClick={() => setRecording(false)}>
                  <Square className="size-4" />
                  Stop recording
                </Button>
              ) : (
                <Button onClick={() => setRecording(true)}>
                  <Video className="size-4" />
                  Start recording
                </Button>
              )}
              <Button
                variant="outline"
                disabled={isLast}
                onClick={() => {
                  setRecording(false);
                  setIndex((value) => Math.min(value + 1, mockVideoQuestions.length - 1));
                }}
              >
                Next question
              </Button>
              <Button
                variant="secondary"
                className="sm:ml-auto"
                onClick={() => navigate({ to: "/interview/video-result" })}
              >
                Finish interview
              </Button>
            </CardContent>
          </Card>

          <Alert variant="destructive">
            <TriangleAlert className="size-4" />
            <AlertTitle>Warning: stay in frame</AlertTitle>
            <AlertDescription>
              Placeholder warning. Later this will fire when your face leaves the frame, the tab
              loses focus, or the microphone goes silent.
            </AlertDescription>
          </Alert>
        </div>

        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle className="text-base">Device status</CardTitle>
              <CardDescription>Static placeholders for now.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="flex items-center justify-between rounded-lg bg-secondary/60 px-4 py-3">
                <span className="flex items-center gap-2.5 text-sm font-medium">
                  <Camera className="size-4 text-muted-foreground" />
                  Camera
                </span>
                <Badge variant="secondary">Not connected</Badge>
              </div>
              <div className="rounded-lg bg-secondary/60 px-4 py-3">
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-2.5 text-sm font-medium">
                    <Mic className="size-4 text-muted-foreground" />
                    Microphone level
                  </span>
                  <Badge variant="secondary">Placeholder</Badge>
                </div>
                <Progress value={42} className="mt-3 h-1.5" />
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-base">Before you start</CardTitle>
            </CardHeader>
            <CardContent>
              <ul className="space-y-2.5 text-sm text-muted-foreground">
                {[
                  "Sit with a light source in front of you, not behind",
                  "Keep answers between 60 and 120 seconds",
                  "Speak slightly slower than you would in conversation",
                  "You can stop and leave at any point",
                ].map((tip) => (
                  <li key={tip} className="flex gap-2.5">
                    <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-primary" />
                    {tip}
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="flex gap-3 pt-6 text-sm text-muted-foreground">
              <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warning" />
              Recordings will stay private to your account once storage is connected.
            </CardContent>
          </Card>
        </div>
      </div>
    </PageShell>
  );
}
