from django.shortcuts import render, redirect, get_object_or_404
from django.contrib import messages
from django.contrib.auth import login, logout
from django.contrib.auth.forms import AuthenticationForm
from django.contrib.auth.decorators import login_required
from rest_framework import viewsets, permissions, status
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import StudentProfile, Course, LearningPath
from .forms import RegisterForm, ProfileUpdateForm, GeneratePathForm
from .serializers import StudentProfileSerializer, CourseSerializer, LearningPathSerializer
from .services import generate_full_path


def _get_or_create_profile(user):
    profile, _ = StudentProfile.objects.get_or_create(
        user=user,
        defaults={
            'full_name': user.get_full_name() or user.username,
            'skills': '',
            'interests': '',
            'learning_goals': '',
            'experience_level': 'beginner',
        },
    )
    return profile


def register_view(request):
    if request.user.is_authenticated:
        return redirect('dashboard')
    if request.method == 'POST':
        form = RegisterForm(request.POST)
        if form.is_valid():
            user = form.save()
            login(request, user)
            messages.success(request, f"Welcome, {user.profile.full_name}! Your journey starts now.")
            return redirect('dashboard')
        messages.error(request, "Please fix the errors below.")
    else:
        form = RegisterForm()
    return render(request, 'register.html', {'form': form})


def login_view(request):
    if request.user.is_authenticated:
        return redirect('dashboard')
    if request.method == 'POST':
        form = AuthenticationForm(data=request.POST)
        if form.is_valid():
            user = form.get_user()
            _get_or_create_profile(user)
            login(request, user)
            return redirect('dashboard')
        messages.error(request, "Invalid username or password.")
    else:
        form = AuthenticationForm()
    return render(request, 'login.html', {'form': form})


def logout_view(request):
    logout(request)
    return redirect('login')


@login_required
def dashboard_view(request):
    profile = _get_or_create_profile(request.user)
    recent_paths = LearningPath.objects.filter(student=profile)[:3]
    total_paths = LearningPath.objects.filter(student=profile).count()
    return render(request, 'dashboard.html', {
        'profile': profile,
        'recent_paths': recent_paths,
        'total_paths': total_paths,
    })


@login_required
def profile_view(request):
    profile = _get_or_create_profile(request.user)
    return render(request, 'profile.html', {'profile': profile, 'student': profile})


@login_required
def profile_update_view(request):
    profile = _get_or_create_profile(request.user)
    if request.method == 'POST':
        form = ProfileUpdateForm(request.POST, request.FILES, instance=profile)
        if form.is_valid():
            form.save()
            messages.success(request, "Profile updated successfully!")
            return redirect('profile')
        messages.error(request, "Please fix the errors.")
    else:
        form = ProfileUpdateForm(instance=profile)
    return render(request, 'profile_update.html', {'form': form, 'profile': profile})


@login_required
def profile_delete_view(request):
    if request.method == 'POST':
        user = request.user
        logout(request)
        user.delete()
        messages.success(request, "Your account has been deleted.")
        return redirect('register')
    return render(request, 'profile_delete.html')


@login_required
def generate_view(request):
    profile = _get_or_create_profile(request.user)
    if request.method == 'POST':
        form = GeneratePathForm(request.POST)
        if form.is_valid():
            goal = form.cleaned_data['goal']
            time_available = request.POST.get('time_available', '10')
            preferred_duration = request.POST.get('preferred_duration', '12')
            enriched_goal = f"{goal} (Time: {time_available} hrs/week, Target: {preferred_duration} weeks)"
            try:
                roadmap, youtube_videos, _ = generate_full_path(profile, enriched_goal)
                path = LearningPath.objects.create(
                    student=profile,
                    title=roadmap.get('title', 'My Learning Path')[:200],
                    goal=goal,
                    experience_level=profile.experience_level,
                    roadmap_json=roadmap,
                    youtube_json=youtube_videos,
                )
                messages.success(request, "Your AI roadmap is ready!")
                return redirect('roadmap', pk=path.id)
            except Exception as exc:
                messages.error(request, f"AI generation failed: {exc}")
    else:
        form = GeneratePathForm()
    return render(request, 'generate.html', {'form': form, 'profile': profile, 'student': profile})


@login_required
def roadmap_view(request, pk):
    profile = _get_or_create_profile(request.user)
    path = get_object_or_404(LearningPath, pk=pk, student=profile)
    return render(request, 'roadmap.html', {
        'path': path,
        'roadmap': path.roadmap_json,
        'youtube': path.youtube_json,
    })


@login_required
def history_view(request):
    profile = _get_or_create_profile(request.user)
    paths = LearningPath.objects.filter(student=profile).order_by('-id')
    return render(request, 'history.html', {
        'profile': profile,
        'paths': paths,
        'roadmaps': paths,
    })


@login_required
def history_delete_view(request, pk):
    profile = _get_or_create_profile(request.user)
    path = get_object_or_404(LearningPath, pk=pk, student=profile)
    if request.method == 'POST':
        path.delete()
        messages.success(request, "Learning path deleted.")
        return redirect('history')
    return render(request, 'history_delete.html', {'path': path})


class StudentProfileViewSet(viewsets.ModelViewSet):
    queryset = StudentProfile.objects.all()
    serializer_class = StudentProfileSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        if self.request.user.is_staff:
            return StudentProfile.objects.all()
        return StudentProfile.objects.filter(user=self.request.user)


class CourseViewSet(viewsets.ReadOnlyModelViewSet):
    queryset = Course.objects.all()
    serializer_class = CourseSerializer
    permission_classes = [permissions.AllowAny]


class LearningPathViewSet(viewsets.ModelViewSet):
    queryset = LearningPath.objects.all()
    serializer_class = LearningPathSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_queryset(self):
        if self.request.user.is_staff:
            return LearningPath.objects.all()
        return LearningPath.objects.filter(student__user=self.request.user)


class GeneratePathAPIView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request):
        profile = _get_or_create_profile(request.user)
        goal = (request.data.get('goal') or '').strip()
        if not goal:
            return Response({'error': 'goal is required'}, status=status.HTTP_400_BAD_REQUEST)

        try:
            roadmap, youtube_videos, _ = generate_full_path(profile, goal)
            path = LearningPath.objects.create(
                student=profile,
                title=roadmap.get('title', 'My Learning Path')[:200],
                goal=goal,
                experience_level=profile.experience_level,
                roadmap_json=roadmap,
                youtube_json=youtube_videos,
            )
            serializer = LearningPathSerializer(path)
            return Response(serializer.data, status=status.HTTP_201_CREATED)
        except Exception as exc:
            return Response({'error': str(exc)}, status=status.HTTP_500_INTERNAL_SERVER_ERROR)
