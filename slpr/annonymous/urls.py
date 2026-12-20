from django.urls import path, include
from rest_framework.routers import DefaultRouter
from . import views
from . import api_v1

router = DefaultRouter()
router.register(r'api/students', views.StudentProfileViewSet)
router.register(r'api/courses', views.CourseViewSet)
router.register(r'api/paths', views.LearningPathViewSet)

urlpatterns = [
    # Legacy Django Template Routes
    path('', views.login_view, name='home'),
    path('register/', views.register_view, name='register'),
    path('login/', views.login_view, name='login'),
    path('logout/', views.logout_view, name='logout'),
    path('dashboard/', views.dashboard_view, name='dashboard'),
    path('profile/', views.profile_view, name='profile'),
    path('profile/update/', views.profile_update_view, name='profile-update'),
    path('profile/delete/', views.profile_delete_view, name='profile-delete'),
    path('generate/', views.generate_view, name='generate'),
    path('roadmap/<int:pk>/', views.roadmap_view, name='roadmap'),
    path('history/', views.history_view, name='history'),
    path('history/delete/<int:pk>/', views.history_delete_view, name='history-delete'),

    # Legacy DRF Router
    path('', include(router.urls)),
    path('api/generate/', views.GeneratePathAPIView.as_view(), name='api-generate'),

    # Versioned REST API v1
    path('api/v1/health/', api_v1.HealthCheckAPIView.as_view(), name='api-v1-health'),
    path('api/v1/schema/', api_v1.OpenAPISchemaAPIView.as_view(), name='api-v1-schema'),
    path('api/v1/docs/', api_v1.SwaggerUIView.as_view(), name='api-v1-docs'),
    path('api/v1/auth/register/', api_v1.RegisterAPIView.as_view(), name='api-v1-register'),
    path('api/v1/auth/login/', api_v1.LoginAPIView.as_view(), name='api-v1-login'),
    path('api/v1/auth/refresh/', api_v1.RefreshAPIView.as_view(), name='api-v1-refresh'),
    path('api/v1/auth/logout/', api_v1.LogoutAPIView.as_view(), name='api-v1-logout'),
    path('api/v1/auth/me/', api_v1.MeAPIView.as_view(), name='api-v1-me'),
    path('api/v1/recommendations/preview/', api_v1.RecommendationPreviewAPIView.as_view(), name='api-v1-preview'),
    path('api/v1/news/', api_v1.TechNewsAPIView.as_view(), name='api-v1-news'),
    path('api/v1/careers/outlook/', api_v1.CareerOutlookAPIView.as_view(), name='api-v1-career-outlook'),
    path('api/v1/paths/', api_v1.LearningPathListCreateAPIView.as_view(), name='api-v1-paths'),
    path('api/v1/paths/<int:pk>/', api_v1.LearningPathDetailAPIView.as_view(), name='api-v1-path-detail'),
    path('api/v1/courses/', api_v1.CourseCatalogAPIView.as_view(), name='api-v1-courses'),
]
