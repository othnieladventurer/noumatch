from rest_framework import status
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from admin_dashboard.services.mobile_events import ingest_mobile_events


class MobileEventIngestView(APIView):
    """Acceptance endpoint for allowlisted, idempotent mobile telemetry."""

    permission_classes = [IsAuthenticated]

    def post(self, request):
        events = request.data.get("events")
        if events is None and request.data.get("event_type"):
            events = [request.data]
        if events is None:
            return Response({"error": "events list is required."}, status=status.HTTP_400_BAD_REQUEST)
        try:
            result = ingest_mobile_events(request.user, events)
        except ValueError as exc:
            return Response({"error": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
        return Response(result, status=status.HTTP_201_CREATED if result["accepted"] else status.HTTP_200_OK)
