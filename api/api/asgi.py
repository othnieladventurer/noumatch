# api/asgi.py
import os
from django.core.asgi import get_asgi_application

os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'api.settings')

# Initialize Django ASGI application
django_asgi_app = get_asgi_application()

# Import these AFTER Django is initialized
from channels.routing import ProtocolTypeRouter, URLRouter
from channels.auth import AuthMiddlewareStack
from channels.security.websocket import AllowedHostsOriginValidator
from notifications.consumers import NotificationConsumer
from chat.routing import websocket_urlpatterns as chat_websocket_urlpatterns
from django.urls import path

class NativeFriendlyOriginValidator:
    """Allow WebSocket clients that send no Origin header (native mobile apps).

    Browsers always send Origin, so cross-site browser connections are still
    validated. Native apps authenticate per connection with their JWT token.
    """

    def __init__(self, application):
        self.validator = AllowedHostsOriginValidator(application)

    async def __call__(self, scope, receive, send):
        has_origin = any(name.lower() == b"origin" for name, _ in scope.get("headers", []))
        if scope["type"] == "websocket" and not has_origin:
            await self.validator.application(scope, receive, send)
            return
        await self.validator(scope, receive, send)


application = ProtocolTypeRouter({
    'http': django_asgi_app,
    'websocket': NativeFriendlyOriginValidator(
        AuthMiddlewareStack(
            URLRouter([
                path('ws/notifications/', NotificationConsumer.as_asgi()),
                *chat_websocket_urlpatterns,
            ])
        )
    ),
})
